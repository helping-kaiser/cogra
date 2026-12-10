//! Exports `client-crypto-vectors.json` (repo root) — the cross-language
//! golden vectors pinning the client-side crypto the Kotlin and TypeScript
//! apps re-implement: the deterministic CBOR subset, the tagged hashing and
//! Ed25519 signing, the admission-handshake messages (l1::proposal), the
//! key-backup blob format (auth.md "Blob format (v1)"), and the device-lock
//! record format (auth.md "Device lock").
//!
//! The default run asserts the committed file matches this crate, so drift
//! fails `cargo test`; `make vectors` (UPDATE_CLIENT_VECTORS=1) rewrites it.
//! Every value is derived from fixed seeds — nothing here is random.

use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use common::l1::crypto::{self, tags};
use common::l1::device_lock::{self, Binding};
use common::l1::encoding::Encoder;
use common::l1::handshake::{self, canonical_deps, pre_commitment_msg};
use common::l1::key_backup::{self, RecoveryCode};
use common::l1::proposal;
use common::l1::{ActId, ActorKey, NodeId, Proposal, StructuralBody, wire};
use ed25519_dalek::SigningKey;
use serde_json::{Value, json};

fn seq_bytes(start: u8, len: usize) -> Vec<u8> {
    (0..len).map(|i| start.wrapping_add(i as u8)).collect()
}

fn hx(b: &[u8]) -> String {
    hex::encode(b)
}

fn unhex(s: &str) -> Vec<u8> {
    hex::decode(s).expect("a vector's hex literal decodes")
}

fn cbor(build: impl FnOnce(&mut Encoder)) -> String {
    let mut e = Encoder::new();
    build(&mut e);
    hx(&e.finish())
}

/// One locked record under a fixed secret, salt and nonce, every step
/// exported, plus the bindings the same record must refuse to open under —
/// another account, another kind, another key, and the kind/key split a
/// bare concatenation would have read as the same binding.
fn device_lock_vectors(plaintext: &[u8]) -> Value {
    let secret: [u8; device_lock::SECRET_LEN] = seq_bytes(0x81, device_lock::SECRET_LEN)
        .try_into()
        .expect("secret bytes");
    let salt: [u8; device_lock::HKDF_SALT_LEN] = seq_bytes(0x91, device_lock::HKDF_SALT_LEN)
        .try_into()
        .expect("salt bytes");
    let nonce: [u8; device_lock::AES_NONCE_LEN] = seq_bytes(0xa1, device_lock::AES_NONCE_LEN)
        .try_into()
        .expect("nonce bytes");
    let account = uuid::Uuid::from_slice(&seq_bytes(0xb1, 16)).expect("16 bytes");
    let binding = Binding {
        account,
        kind: "identity",
        key: "actor",
    };
    let record = device_lock::seal_with(&secret, &salt, &nonce, &binding, plaintext);
    assert_eq!(
        device_lock::open(&secret, &record, &binding).expect("the record opens under its lock"),
        plaintext
    );
    let other_account = uuid::Uuid::from_slice(&seq_bytes(0xc1, 16)).expect("16 bytes");
    let refusals = [
        (other_account, "identity", "actor"),
        (account, "draft", "actor"),
        (account, "identity", "draft"),
        (account, "identityac", "tor"),
    ]
    .map(|(account, kind, key)| {
        let wrong = Binding { account, kind, key };
        assert!(device_lock::open(&secret, &record, &wrong).is_err());
        json!({"accountId": account.to_string(), "recordKindUtf8": kind, "recordKeyUtf8": key})
    });
    json!({
        "secretHex": hx(&secret),
        "secretBase64": B64.encode(secret),
        "hkdfInfoUtf8": "cogra:device-lock:v1",
        "hkdfSaltHex": hx(&salt),
        "lockKeyHex": hx(&device_lock::lock_key(&secret, &salt)),
        "aesNonceHex": hx(&nonce),
        "accountId": account.to_string(),
        "recordKindUtf8": binding.kind,
        "recordKeyUtf8": binding.key,
        "associatedDataHex": hx(&device_lock::associated_data(&record[..device_lock::HEADER_LEN], &binding)),
        "plaintextHex": hx(plaintext),
        "recordHex": hx(&record),
        "refusedBindings": refusals,
    })
}

fn tagged(tag: &[u8], parts: &[&[u8]]) -> Value {
    json!({
        "tagUtf8": String::from_utf8(tag.to_vec()).expect("tags are ASCII"),
        "partsHex": parts.iter().map(|p| hx(p)).collect::<Vec<_>>(),
        "digestHex": hx(&crypto::sha256_tagged(tag, parts)),
    })
}

/// Every family's wire name and the act identifier it renders, so all 19
/// are pinned cross-language rather than the five the handshake happens
/// to exercise.
///
/// The wire names are embedded in every act identifier and therefore in
/// every signing base, so a client whose spelling drifts signs a
/// different record than it displays.
fn family_vectors() -> Value {
    json!(
        common::l1::Family::ALL
            .into_iter()
            .map(|family| {
                let id = ActId::new("alice-addr", 1, family).expect("a valid author atom");
                json!({"wireName": family.as_str(), "actId": id.to_string()})
            })
            .collect::<Vec<_>>()
    )
}

/// Inputs every implementation must refuse, and the boundary they name.
///
/// The positive paths were pinned from the first version of this
/// document; the refusals never were, so each language's decoder drew its
/// own acceptance boundary and the three were never compared. A grammar
/// one side accepts and another refuses is a write the browser approves
/// and the phone rejects — a divergence no positive vector can see.
///
/// Every entry is asserted refused by the reference below, so the
/// document cannot claim a refusal the reference does not reach.
fn rejection_vectors() -> Value {
    let wire_cases: [(&str, Vec<u8>); 6] = [
        ("an empty wire frame", vec![]),
        ("a proposal frame that is not an array", vec![0x01]),
        ("a proposal frame of the wrong arity", {
            let mut e = Encoder::new();
            e.array(2).uint(1).uint(1);
            e.finish()
        }),
        (
            "a proposal frame truncated inside its head",
            vec![0x9b, 0xff, 0xff],
        ),
        ("a proposal frame with trailing bytes", {
            let mut framed = wire::encode_proposal(&Proposal {
                body: StructuralBody {
                    author: "alice-addr".into(),
                    seq: 1,
                    family: common::l1::Family::Opinion,
                    middle: None,
                    target: NodeId::parse("prof:bob").expect("valid node id"),
                    p_d: 1.0,
                    p_i: -0.25,
                    settlement_ref: None,
                    license: None,
                    asserted_parents: vec![],
                },
                payload: b"hello, cogra".to_vec(),
                deps: vec![],
            });
            framed.push(0x00);
            framed
        }),
        ("a non-minimal CBOR head", vec![0x98, 0x02, 0x01, 0x01]),
    ];

    let identifier_cases: [(&str, &str); 5] = [
        ("an act id with too few parts", "act:alice:1"),
        ("an act id with an unknown family", "act:alice:1:nonsense"),
        ("an act id with a signed sequence", "act:alice:+1:opinion"),
        (
            "an act id with a non-numeric sequence",
            "act:alice:x:opinion",
        ),
        (
            "an act id whose sequence overflows u64",
            "act:alice:18446744073709551616:opinion",
        ),
    ];

    let mut out = Vec::new();
    for (case, bytes) in wire_cases {
        assert!(
            wire::decode_proposal(&bytes).is_err(),
            "{case}: the reference refuses this frame"
        );
        out.push(json!({"case": case, "what": "decodeProposal", "hex": hx(&bytes)}));
    }
    for (case, text) in identifier_cases {
        assert!(
            ActId::parse(text).is_err(),
            "{case}: the reference refuses this identifier"
        );
        out.push(json!({"case": case, "what": "parseActId", "text": text}));
    }
    json!(out)
}

/// One structural body, as the document states it.
///
/// `seq` travels as a STRING, not a number. It is `u64` on every side,
/// and a JSON number above 2^53 loses precision in a JavaScript reader
/// before any assertion runs — a large-sequence vector would then produce
/// a different act id than the reference encoded, and read as a
/// misleading diff or a false pass.
fn body_json(b: &StructuralBody) -> Value {
    json!({
        "author": b.author,
        "seq": b.seq.to_string(),
        "family": b.family.as_str(),
        "middle": b.middle.as_ref().map(|m| m.to_string()),
        "target": b.target.to_string(),
        "pD": b.p_d,
        "pI": b.p_i,
        "settlementRef": b.settlement_ref.as_ref().map(|r| r.to_string()),
        "license": b.license,
        "assertedParents": b.asserted_parents.iter().map(|p| p.to_string()).collect::<Vec<_>>(),
        "actId": b.act_id().to_string(),
        "canonicalBytesHex": hx(&b.canonical_bytes()),
    })
}

fn encoding_vectors() -> Value {
    json!([
        {"value": "uint 0", "cborHex": cbor(|e| { e.uint(0); })},
        {"value": "uint 23", "cborHex": cbor(|e| { e.uint(23); })},
        {"value": "uint 24", "cborHex": cbor(|e| { e.uint(24); })},
        {"value": "uint 255", "cborHex": cbor(|e| { e.uint(255); })},
        {"value": "uint 256", "cborHex": cbor(|e| { e.uint(256); })},
        {"value": "uint 65535", "cborHex": cbor(|e| { e.uint(65535); })},
        {"value": "uint 65536", "cborHex": cbor(|e| { e.uint(65536); })},
        {"value": "uint 4294967295", "cborHex": cbor(|e| { e.uint(4_294_967_295); })},
        {"value": "uint 4294967296", "cborHex": cbor(|e| { e.uint(4_294_967_296); })},
        {"value": "bytes ''", "cborHex": cbor(|e| { e.bytes(b""); })},
        {"value": "bytes 0102", "cborHex": cbor(|e| { e.bytes(&[1, 2]); })},
        {"value": "text ''", "cborHex": cbor(|e| { e.text(""); })},
        {"value": "text 'cogra'", "cborHex": cbor(|e| { e.text("cogra"); })},
        {"value": "text 'héllo → ✓'", "cborHex": cbor(|e| { e.text("héllo → ✓"); })},
        {"value": "float 0.0", "cborHex": cbor(|e| { e.float(0.0); })},
        {"value": "float 1.0", "cborHex": cbor(|e| { e.float(1.0); })},
        {"value": "float -1.0", "cborHex": cbor(|e| { e.float(-1.0); })},
        {"value": "float 0.5", "cborHex": cbor(|e| { e.float(0.5); })},
        {"value": "float -0.25", "cborHex": cbor(|e| { e.float(-0.25); })},
        {"value": "null", "cborHex": cbor(|e| { e.null(); })},
        {"value": "array(0)", "cborHex": cbor(|e| { e.array(0); })},
        {"value": "array(2)[uint 1, array(1)[text 'x']]", "cborHex": cbor(|e| {
            e.array(2);
            e.uint(1);
            e.array(1);
            e.text("x");
        })},
    ])
}

/// The signature-refusal corpus: the acceptance boundary the seam requires,
/// stated as inputs every implementation must refuse.
///
/// Three languages verify these signatures with three libraries, and the
/// load-bearing direction is the host seal — a client deciding whether to
/// approve what the backend sealed. A boundary difference would surface as
/// "the phone refuses a write the browser approved", never as a failing
/// test, so the reference's verdict is exported and pinned instead.
///
/// Each entry is refused by `crypto::verify` here, asserted below. `refusal`
/// names why, so an implementation that accepts one knows which check it is
/// missing rather than only that it disagreed.
///
/// EVERY small-order public key is exported, not one sample of them. A
/// client that cannot compute the order of a point — the browser, which
/// has no curve primitive for it — refuses this class from a table, and a
/// table checked against one member is a table that passes while missing
/// the other seven. The whole class travels so the pin is the class.
///
/// The neutral element is the readable case: order 1, so the group
/// equation collapses to `[S]B = R` and the pair `(R, S) = (identity, 0)`
/// satisfies it for every message. Only strict verification — which
/// refuses a small-order `A` — rejects it. The non-canonical `S` is the
/// scalar-range check every conforming verifier owes, whatever else it
/// does.
const SMALL_ORDER_KEYS: [&str; 8] = [
    "0100000000000000000000000000000000000000000000000000000000000000",
    "0000000000000000000000000000000000000000000000000000000000000000",
    "0000000000000000000000000000000000000000000000000000000000000080",
    "ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f",
    "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05",
    "26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85",
    "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a",
    "c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa",
];

fn signature_refusals(actor_signing: &SigningKey, sample: &[u8]) -> Value {
    let actor_pubkey = hx(actor_signing.verifying_key().as_bytes());
    let tag = String::from_utf8(tags::SEALED_ACT_APPROVAL.to_vec()).expect("ASCII");

    let mut small_order_sig = [0u8; 64];
    small_order_sig[0] = 1;

    let mut non_canonical_s = sample.to_vec();
    non_canonical_s[32..].fill(0xFF);

    let mut long = sample.to_vec();
    long.push(0);

    let mut cases = vec![json!({
        "case": "non-canonical scalar S",
        "refusal": "S is not in [0, ℓ)",
        "publicKeyHex": actor_pubkey,
        "tagUtf8": tag,
        "msgUtf8": "cogra",
        "signatureHex": hx(&non_canonical_s),
    })];

    for key_hex in SMALL_ORDER_KEYS {
        let bytes = unhex(key_hex);
        cases.push(json!({
            "case": format!("small-order public key {key_hex}"),
            "refusal": "A is a small-order point; the signature verifies under the ordinary equation for every message",
            "publicKeyHex": key_hex,
            "tagUtf8": tag,
            "msgUtf8": "cogra",
            "signatureHex": hx(&small_order_sig),
        }));
        let key = crypto::verifying_key_from_bytes(&bytes)
            .unwrap_or_else(|| panic!("{key_hex}: a small-order encoding still parses as a key"));
        assert!(
            !crypto::verify(&key, tags::SEALED_ACT_APPROVAL, b"cogra", &small_order_sig),
            "the small-order key {key_hex} is refused by the reference"
        );
    }

    for (case, signature) in [
        ("63-byte signature", &sample[..63]),
        ("65-byte signature", long.as_slice()),
    ] {
        cases.push(json!({
            "case": case,
            "refusal": "a signature is exactly 64 bytes",
            "publicKeyHex": actor_pubkey,
            "tagUtf8": tag,
            "msgUtf8": "cogra",
            "signatureHex": hx(signature),
        }));
    }

    for (case, signature) in [
        ("non-canonical scalar S", non_canonical_s.as_slice()),
        ("63-byte signature", &sample[..63]),
        ("65-byte signature", long.as_slice()),
    ] {
        let key = crypto::verifying_key_from_bytes(actor_signing.verifying_key().as_bytes())
            .unwrap_or_else(|| panic!("{case}: the key parses, so the refusal is the signature's"));
        assert!(
            !crypto::verify(&key, tags::SEALED_ACT_APPROVAL, b"cogra", signature),
            "{case} is refused by the reference"
        );
    }

    Value::Array(cases)
}

/// The typed-input corpus for the recovery code: what a person may hand
/// the parser, and what the reference makes of it.
///
/// The display direction was already pinned; the reading direction was
/// each client's own guess, and the guesses differed exactly where no two
/// languages agree — the separator class. `expect` is `bytes` for an
/// input that parses (the code's own 16 bytes) and otherwise names the
/// refusal, so a client that accepts a code the reference refuses fails
/// here rather than opening a blob nobody else can.
///
/// Every entry is asserted against the reference below, so the document
/// cannot record a verdict the reference does not actually reach.
///
/// The unit-separator case puts U+001C IN PLACE OF a code character
/// rather than between two: a parser that wrongly strips it would then
/// refuse for length instead, and the two verdicts have to stay
/// distinguishable for the case to catch anything.
fn recovery_code_inputs(code: &RecoveryCode) -> Value {
    let display = code.display();
    let squashed = display.replace('-', "");
    let accepted: [(&str, String); 10] = [
        ("the display form", display.clone()),
        ("lower case", display.to_lowercase()),
        ("no grouping", squashed.clone()),
        ("spaces for hyphens", display.replace('-', " ")),
        ("a non-breaking space", display.replace('-', "\u{a0}")),
        ("an em space", display.replace('-', "\u{2003}")),
        ("a next-line separator", display.replace('-', "\u{85}")),
        ("tabs and newlines", display.replace('-', "\t\n")),
        ("a pasted byte-order mark", format!("\u{feff}{display}")),
        ("leading and trailing space", format!("  {display}\u{a0}\n")),
    ];
    let refused: [(&str, String, &str); 5] = [
        ("empty", String::new(), "length"),
        (
            "one character short",
            squashed[..squashed.len() - 1].to_string(),
            "length",
        ),
        ("one character long", format!("{squashed}0"), "length"),
        (
            "a unit separator, which Unicode does not call white space",
            format!("{}\u{1c}", &squashed[..squashed.len() - 1]),
            "character",
        ),
        (
            "trailing pad bits set",
            format!("{}1", &squashed[..squashed.len() - 1]),
            "padBits",
        ),
    ];

    let mut out = Vec::new();
    for (case, input) in accepted {
        let parsed = RecoveryCode::from_input(&input)
            .unwrap_or_else(|e| panic!("{case}: the reference accepts this input ({e})"));
        assert_eq!(parsed.bytes(), code.bytes(), "{case}");
        out.push(json!({
            "case": case,
            "input": input,
            "expect": "bytes",
            "bytesHex": hx(code.bytes()),
        }));
    }
    for (case, input, refusal) in refused {
        let error = RecoveryCode::from_input(&input)
            .err()
            .unwrap_or_else(|| panic!("{case}: the reference refuses this input"));
        let named = match error {
            key_backup::RecoveryCodeError::Length => "length",
            key_backup::RecoveryCodeError::Character(_) => "character",
            key_backup::RecoveryCodeError::PadBits => "padBits",
        };
        assert_eq!(named, refusal, "{case}");
        out.push(json!({"case": case, "input": input, "expect": refusal}));
    }
    json!(out)
}

/// A pre-commitment blob of the one-nonce handshake:
/// `[1, nonce, pre-signature]`.
fn one_nonce_blob(nonce: &[u8], pre_signature: &[u8]) -> Vec<u8> {
    let mut e = Encoder::new();
    e.array(3).uint(1).bytes(nonce).bytes(pre_signature);
    e.finish()
}

/// The parts of a one-nonce verified act, in its wire order.
struct OneNonceAct<'a> {
    proposal: &'a Proposal,
    author_pubkey: &'a [u8],
    nonce: &'a [u8],
    pre_signature: &'a [u8],
    pre_commitment: &'a [u8],
    content_salt: &'a [u8],
    deps_salt: &'a [u8],
    content_commitment: &'a [u8],
    deps_commitment: &'a [u8],
    host_seal: &'a [u8],
}

/// A verified act of the one-nonce handshake: version 1, fifteen items,
/// the payload and the nonce inside, both editions 1.
fn one_nonce_act(act: &OneNonceAct<'_>) -> Vec<u8> {
    let mut e = Encoder::new();
    e.array(15)
        .uint(1)
        .bytes(&act.proposal.body.canonical_bytes())
        .bytes(&act.proposal.payload)
        .array(act.proposal.deps.len() as u64);
    for dep in &act.proposal.deps {
        e.text(&dep.to_string());
    }
    for part in [
        act.author_pubkey,
        act.nonce,
        act.pre_signature,
        act.pre_commitment,
        act.content_salt,
        act.deps_salt,
        act.content_commitment,
        act.deps_commitment,
    ] {
        e.bytes(part);
    }
    e.uint(1).uint(1).bytes(act.host_seal);
    e.finish()
}

fn utf8(tag: &[u8]) -> String {
    String::from_utf8(tag.to_vec()).expect("tags are ASCII")
}

/// The handshake with one nonce per removable projection (l1::proposal),
/// run the way the device and the reference host perform it under two
/// fixed nonces of distinct byte runs and the same fixed salts and host as
/// `handshake`, every intermediate exported and the device's approval path
/// made to accept the fixture. Returns the group, its refusals — sealed
/// acts the device must not approve, each validly resealed so only the
/// device's own check catches it, plus the one-nonce wire frames its
/// decoders refuse as their version — and the device refusals of
/// [`device_refusals`].
fn proposal_handshake_vectors(
    actor: &ActorKey,
    actor_signing: &SigningKey,
    host: &SigningKey,
    host_seed: &[u8; 32],
    proposal: &Proposal,
) -> (Value, Value, Value) {
    let content_nonce = seq_bytes(0x2A, crypto::SALT_LEN);
    let dependency_nonce = seq_bytes(0x6A, crypto::SALT_LEN);
    let act_id = proposal.body.act_id();
    let id = act_id.to_string();
    let deps_bytes = canonical_deps(&proposal.deps);

    let digest_content = crypto::sha256_tagged(
        proposal::domain_tags::PRE_DIGEST_CONTENT,
        &[id.as_bytes(), &content_nonce, &proposal.payload],
    );
    let digest_deps = crypto::sha256_tagged(
        proposal::domain_tags::PRE_DIGEST_DEPS,
        &[id.as_bytes(), &dependency_nonce, &deps_bytes],
    );
    let msg = pre_commitment_msg(&proposal.body, &digest_content, &digest_deps);
    let pre_commitment = crypto::sha256_tagged(proposal::domain_tags::PRE_COMMITMENT, &[&msg]);
    let pre_signature = crypto::sign_digest(actor_signing, &pre_commitment);

    let pre = proposal::PreSigned::sign_with_nonces(
        actor,
        proposal.clone(),
        content_nonce.clone(),
        dependency_nonce.clone(),
    );
    assert_eq!(pre.content_pre_digest(), digest_content);
    assert_eq!(pre.dependency_pre_digest(), digest_deps);
    assert_eq!(
        pre.pre_commitment(),
        pre_commitment,
        "the exported steps are the reference's own"
    );
    assert_eq!(pre.pre_signature, pre_signature);

    let content_salt = seq_bytes(0xC1, crypto::SALT_LEN);
    let deps_salt = seq_bytes(0xE1, crypto::SALT_LEN);
    let submission = pre.submission();
    submission
        .verify_pre_commitment()
        .expect("the host verifies the submission without the content pair");
    let sealed = submission
        .seal(host, content_salt.clone(), deps_salt.clone())
        .expect("the reference host seals the submission");
    let content_commitment = crypto::sha256_tagged(
        proposal::domain_tags::COMMIT_CONTENT,
        &[
            id.as_bytes(),
            &pre_commitment,
            &content_salt,
            &digest_content,
        ],
    );
    let deps_commitment = crypto::sha256_tagged(
        proposal::domain_tags::COMMIT_DEPS,
        &[id.as_bytes(), &pre_commitment, &deps_salt, &deps_bytes],
    );
    assert_eq!(sealed.act.content_commitment, content_commitment);
    assert_eq!(sealed.act.dependency_commitment, deps_commitment);
    let seal_msg = sealed.act.seal_message();
    let mut approval_encoder = Encoder::new();
    approval_encoder.array(4);
    approval_encoder.bytes(&proposal.body.canonical_bytes());
    approval_encoder.bytes(&content_commitment);
    approval_encoder.bytes(&deps_commitment);
    approval_encoder.uint(1);
    let approval_msg = approval_encoder.finish();
    assert_eq!(
        handshake::act_approval_message(&proposal.body, &content_commitment, &deps_commitment),
        approval_msg
    );
    let approval_digest = crypto::sha256_tagged(tags::APPROVAL, &[&approval_msg]);
    assert_eq!(sealed.approval_digest(), approval_digest);

    let witness = pre
        .approve(actor, &sealed, host.verifying_key().as_bytes())
        .expect("the device approval path accepts the sealed act");
    assert!(sealed.verify_approval(&pre.author_pubkey, &witness));

    let blob = pre.pre_commitment_blob();
    let wire_blob = blob.encode();
    let wire_sealed = sealed.encode();
    assert_eq!(
        proposal::PreCommitmentBlob::decode(&wire_blob).expect("round-trips"),
        blob
    );
    assert_eq!(
        proposal::SealedAct::decode(&wire_sealed).expect("round-trips"),
        sealed
    );

    let group = json!({
        "tags": {
            "contentPreDigestUtf8": utf8(proposal::domain_tags::PRE_DIGEST_CONTENT),
            "dependencyPreDigestUtf8": utf8(proposal::domain_tags::PRE_DIGEST_DEPS),
            "preCommitmentUtf8": utf8(proposal::domain_tags::PRE_COMMITMENT),
            "contentCommitmentUtf8": utf8(proposal::domain_tags::COMMIT_CONTENT),
            "dependencyCommitmentUtf8": utf8(proposal::domain_tags::COMMIT_DEPS),
            "hostSealUtf8": utf8(tags::HOST_SEAL),
            "approvalUtf8": utf8(tags::APPROVAL),
        },
        "host": {"seedHex": hx(host_seed), "publicKeyHex": hx(host.verifying_key().as_bytes())},
        "proposal": {
            "body": body_json(&proposal.body),
            "payloadHex": hx(&proposal.payload),
            "deps": proposal.deps.iter().map(|d| d.to_string()).collect::<Vec<_>>(),
        },
        "canonicalDepsHex": hx(&deps_bytes),
        "contentNonceHex": hx(&content_nonce),
        "dependencyNonceHex": hx(&dependency_nonce),
        "contentPreDigestHex": hx(&digest_content),
        "dependencyPreDigestHex": hx(&digest_deps),
        "preCommitmentMsgHex": hx(&msg),
        "preCommitmentHex": hx(&pre_commitment),
        "preSignatureHex": hx(&pre_signature),
        "wirePreCommitmentHex": hx(&wire_blob),
        "contentSaltHex": hx(&content_salt),
        "dependencySaltHex": hx(&deps_salt),
        "contentCommitmentHex": hx(&content_commitment),
        "dependencyCommitmentHex": hx(&deps_commitment),
        "contentEdition": sealed.act.content_edition,
        "dependencyEdition": sealed.act.dependency_edition,
        "sealMsgHex": hx(&seal_msg),
        "hostSealHex": hx(&sealed.host_seal),
        "approvalMsgHex": hx(&approval_msg),
        "approvalDigestHex": hx(&approval_digest),
        "wireVerifiedActHex": hx(&wire_sealed),
        "approvalActId": witness.act_id.to_string(),
        "approvalSignatureHex": hx(&witness.approval_signature),
    });

    let reseal = |mut s: proposal::SealedAct| {
        s.host_seal = crypto::sign(host, tags::HOST_SEAL, &s.act.seal_message());
        s
    };
    let mut over_payload = sealed.clone();
    over_payload.act.content_commitment = crypto::commitment(
        proposal::domain_tags::COMMIT_CONTENT,
        id.as_bytes(),
        &pre_commitment,
        &content_salt,
        &proposal.payload,
    )
    .to_vec();
    let mut foreign = sealed.clone();
    foreign.act.pre_commitment = vec![0x55; 32];
    foreign.act.content_commitment = proposal::content_commitment(
        &act_id,
        &foreign.act.pre_commitment,
        &content_salt,
        &digest_content,
    )
    .to_vec();
    foreign.act.dependency_commitment = proposal::dependency_commitment(
        &act_id,
        &foreign.act.pre_commitment,
        &deps_salt,
        &proposal.deps,
    )
    .to_vec();
    let mut content_edition = sealed.clone();
    content_edition.act.content_edition = 1;
    let mut deps_edition = sealed.clone();
    deps_edition.act.dependency_edition = 1;
    let mut cases: Vec<Value> = [
        ("a content commitment over the payload bytes", over_payload),
        ("a pre-commitment the device did not form", foreign),
        ("an unexpected content edition", content_edition),
        ("an unexpected dependency edition", deps_edition),
    ]
    .into_iter()
    .map(|(case, s)| {
        let s = reseal(s);
        assert!(
            pre.approve(actor, &s, host.verifying_key().as_bytes())
                .is_err(),
            "the reference refuses {case}"
        );
        json!({"case": case, "what": "approve", "wireVerifiedActHex": hx(&s.encode())})
    })
    .collect();

    let one_nonce_blob = one_nonce_blob(&content_nonce, &pre_signature);
    assert!(matches!(
        proposal::PreCommitmentBlob::decode(&one_nonce_blob),
        Err(wire::WireError::Version(1))
    ));
    cases.push(json!({
        "case": "a one-nonce pre-commitment blob",
        "what": "decodePreCommitment",
        "refusal": "version 1",
        "hex": hx(&one_nonce_blob),
    }));
    let one_nonce_act = one_nonce_act(&OneNonceAct {
        proposal,
        author_pubkey: &actor.public_key_bytes(),
        nonce: &content_nonce,
        pre_signature: &pre_signature,
        pre_commitment: &pre_commitment,
        content_salt: &content_salt,
        deps_salt: &deps_salt,
        content_commitment: &content_commitment,
        deps_commitment: &deps_commitment,
        host_seal: &sealed.host_seal,
    });
    assert!(matches!(
        proposal::SealedAct::decode(&one_nonce_act),
        Err(wire::WireError::Version(1))
    ));
    cases.push(json!({
        "case": "a one-nonce verified act",
        "what": "decodeVerifiedAct",
        "refusal": "version 1",
        "hex": hx(&one_nonce_act),
    }));

    let device = device_refusals(actor, &pre, &sealed, host, &wire_blob, &wire_sealed);
    (group, json!(cases), device)
}

/// The device's refusals the two-nonce refusals leave out, each with the
/// refusal the device states. An `approve` case is a sealed act the device
/// decodes and must not approve: another body, another pre-signature, a
/// seal by another key, the salts swapped after sealing (the seal does not
/// cover them, so it still verifies), another dependency salt. A decode
/// case is a frame of the current version the decoder refuses: trailing
/// bytes after a whole frame, or a frame of the wrong arity.
fn device_refusals(
    actor: &ActorKey,
    pre: &proposal::PreSigned,
    sealed: &proposal::SealedAct,
    host: &SigningKey,
    wire_blob: &[u8],
    wire_sealed: &[u8],
) -> Value {
    let reseal = |mut s: proposal::SealedAct| {
        s.host_seal = crypto::sign(host, tags::HOST_SEAL, &s.act.seal_message());
        s
    };
    let mut body = sealed.clone();
    body.act.body.p_d = 0.5;
    let mut pre_signature = sealed.clone();
    pre_signature.act.pre_signature = vec![0x77; 64];
    let mut foreign_seal = sealed.clone();
    let other_host = SigningKey::from_bytes(&[0x99; 32]);
    foreign_seal.host_seal = crypto::sign(
        &other_host,
        tags::HOST_SEAL,
        &foreign_seal.act.seal_message(),
    );
    let mut swapped = sealed.clone();
    std::mem::swap(&mut swapped.content_salt, &mut swapped.dependency_salt);
    let mut dependency_salt = sealed.clone();
    dependency_salt.dependency_salt = vec![0x33; crypto::SALT_LEN];
    let different_act = "host returned a different act than was pre-signed";
    let approve_cases = [
        (
            "a body other than the one pre-signed",
            reseal(body),
            different_act,
        ),
        (
            "a pre-signature other than the one pre-signed",
            reseal(pre_signature),
            different_act,
        ),
        ("a seal by another key", foreign_seal, "invalid host seal"),
        (
            "the two salts swapped after sealing",
            swapped,
            "content commitment is not formed over this device's content pre-digest",
        ),
        (
            "another dependency salt after sealing",
            dependency_salt,
            "dependency commitment does not open over the dependency list",
        ),
    ];
    let host_key = host.verifying_key().to_bytes();
    let mut out: Vec<Value> = approve_cases
        .into_iter()
        .map(|(case, s, refusal)| {
            let refused = pre
                .approve(actor, &s, &host_key)
                .err()
                .unwrap_or_else(|| panic!("the reference refuses {case}"));
            assert_eq!(
                refused.to_string(),
                format!("authentication failure: {refusal}"),
                "{case}"
            );
            json!({"case": case, "what": "approve", "refusal": refusal, "hex": hx(&s.encode())})
        })
        .collect();

    let trailing = |frame: &[u8]| [frame, &[0x00]].concat();
    let mut short_blob = Encoder::new();
    short_blob
        .array(3)
        .uint(2)
        .bytes(&pre.content_nonce)
        .bytes(&pre.pre_signature);
    let mut short_act = Encoder::new();
    short_act.array(10).uint(2);
    let decode_cases = [
        (
            "a sealed act with trailing bytes",
            "decodeVerifiedAct",
            trailing(wire_sealed),
        ),
        (
            "a sealed act frame of the wrong arity",
            "decodeVerifiedAct",
            short_act.finish(),
        ),
        (
            "a pre-commitment blob with trailing bytes",
            "decodePreCommitment",
            trailing(wire_blob),
        ),
        (
            "a pre-commitment blob of the wrong arity",
            "decodePreCommitment",
            short_blob.finish(),
        ),
    ];
    for (case, what, bytes) in decode_cases {
        let refusal = if what == "decodeVerifiedAct" {
            assert!(
                proposal::SealedAct::decode(&bytes).is_err(),
                "the reference refuses {case}"
            );
            "malformed verified act"
        } else {
            assert!(
                proposal::PreCommitmentBlob::decode(&bytes).is_err(),
                "the reference refuses {case}"
            );
            "malformed pre-commitment"
        };
        out.push(json!({"case": case, "what": what, "refusal": refusal, "hex": hx(&bytes)}));
    }
    json!(out)
}

/// Builds the whole vector document.
///
/// The handshake section runs exactly as l1::proposal performs it, under
/// fixed nonces and fixed host salts, so every intermediate value is pinned —
/// and the real device approval path is then made to accept the fixture it
/// pins. The key-backup section seals through the shipping module under a
/// fixed code, salt and nonce, with the real open path accepting that
/// fixture in turn. The upload proof (auth.md "Key recovery") has the actor
/// key sign the server's challenge bound to those exact blob bytes.
///
/// `proposalHandshake` and `proposalHandshakeRefusals` pin the handshake
/// with one nonce per removable projection (layer1-interface.md §8.2);
/// `proposalEnvelope` pins the prepared proposal's wire form over the same
/// proposal; `proposalHandshakeDeviceRefusals` the rest of the device's
/// refusals, each with the refusal it states. `version` names the shape
/// of the document, and the number moves only once every client reads a
/// new shape, which is what each client's own version assertion states.
/// Version 4 is the handshake with the approval over the act alone.
fn build_vectors() -> Value {
    let actor_seed: [u8; 32] = seq_bytes(0x01, 32).try_into().expect("32 bytes");
    let actor = ActorKey::from_seed(actor_seed);
    let actor_signing = SigningKey::from_bytes(&actor_seed);
    let host_seed: [u8; 32] = seq_bytes(0x41, 32).try_into().expect("32 bytes");
    let host = SigningKey::from_bytes(&host_seed);

    let sign_msg = b"cogra".to_vec();
    let sign_sample = crypto::sign(&actor_signing, tags::SEALED_ACT_APPROVAL, &sign_msg);
    assert!(
        crypto::verify(
            &actor_signing.verifying_key(),
            tags::SEALED_ACT_APPROVAL,
            &sign_msg,
            &sign_sample,
        ),
        "sign sample verifies"
    );

    let body = StructuralBody {
        author: actor.address(),
        seq: 1,
        family: common::l1::Family::Opinion,
        middle: None,
        target: NodeId::parse("prof:bob").expect("valid node id"),
        p_d: 1.0,
        p_i: -0.25,
        settlement_ref: None,
        license: None,
        asserted_parents: vec![],
    };
    let body_full = StructuralBody {
        author: "alice-addr".into(),
        seq: 7,
        family: common::l1::Family::Review,
        middle: Some(NodeId::parse("mint:act:alice-addr:3:publish").expect("valid node id")),
        target: NodeId::parse("name:general").expect("valid node id"),
        p_d: 0.5,
        p_i: -1.0,
        settlement_ref: Some(ActId::parse("act:alice-addr:5:send").expect("valid act id")),
        license: Some("CC-BY-4.0".into()),
        asserted_parents: vec![
            ActId::parse("act:alice-addr:6:opinion").expect("valid act id"),
            ActId::parse("act:bob:2:opinion").expect("valid act id"),
        ],
    };

    let proposal = Proposal {
        body: body.clone(),
        payload: b"hello, cogra".to_vec(),
        deps: vec![ActId::parse("act:bob:1:registration").expect("valid act id")],
    };
    let wire_proposal = wire::encode_proposal(&proposal);
    assert_eq!(
        wire::decode_proposal(&wire_proposal).expect("round-trips"),
        proposal
    );

    let (proposal_handshake, proposal_handshake_refusals, device_refusals) =
        proposal_handshake_vectors(&actor, &actor_signing, &host, &host_seed, &proposal);

    let code_bytes: [u8; 16] = seq_bytes(0x00, 16).try_into().expect("16 bytes");
    let hkdf_salt: [u8; 16] = seq_bytes(0x51, 16).try_into().expect("16 bytes");
    let aes_nonce: [u8; 12] = seq_bytes(0x61, 12).try_into().expect("12 bytes");
    let code = RecoveryCode::from_bytes(code_bytes);
    let blob = key_backup::seal_with(&actor_seed, &code, &hkdf_salt, &aes_nonce);
    assert_eq!(
        key_backup::open(&blob, &code).expect("the blob opens under the same code"),
        actor_seed
    );
    let mut content_key = [0u8; 32];
    hkdf::Hkdf::<sha2::Sha256>::new(Some(&hkdf_salt), &code_bytes)
        .expand(key_backup::HKDF_INFO, &mut content_key)
        .expect("32 bytes is a valid HKDF-SHA-256 output length");
    let plaintext = {
        let mut e = Encoder::new();
        e.array(2);
        e.bytes(&actor_seed);
        e.uint(1);
        e.finish()
    };

    let upload_challenge: [u8; key_backup::CHALLENGE_LEN] =
        seq_bytes(0x71, key_backup::CHALLENGE_LEN)
            .try_into()
            .expect("challenge bytes");
    let actor_signing = SigningKey::from_bytes(&actor_seed);
    let upload_signature = key_backup::sign_upload(&actor_signing, &upload_challenge, &blob);
    assert!(key_backup::verify_upload(
        &actor_signing.verifying_key(),
        &upload_challenge,
        &blob,
        &upload_signature
    ));

    json!({
        "version": 4,
        "encoding": encoding_vectors(),
        "families": family_vectors(),
        "rejections": rejection_vectors(),
        "sha256Tagged": [
            tagged(tags::PRE_COMMITMENT, &[]),
            tagged(tags::COMMIT_CONTENT, &[b"", &[1, 2]]),
            tagged(tags::SEALED_ACT_APPROVAL, &[b"seal"]),
        ],
        "signing": {
            "seedHex": hx(&actor_seed),
            "publicKeyHex": hx(&actor.public_key_bytes()),
            "realizationAddress": actor.address(),
            "samples": [{
                "tagUtf8": String::from_utf8(tags::SEALED_ACT_APPROVAL.to_vec()).expect("ASCII"),
                "msgUtf8": "cogra",
                "signatureHex": hx(&sign_sample),
            }],
        },
        "signatureRefusals": signature_refusals(&actor_signing, &sign_sample),
        "structuralBodies": [body_json(&body), body_json(&body_full)],
        "proposalEnvelope": {
            "proposal": {
                "body": body_json(&proposal.body),
                "payloadHex": hx(&proposal.payload),
                "deps": proposal.deps.iter().map(|d| d.to_string()).collect::<Vec<_>>(),
            },
            "wireProposalHex": hx(&wire_proposal),
        },
        "proposalHandshake": proposal_handshake,
        "proposalHandshakeRefusals": proposal_handshake_refusals,
        "proposalHandshakeDeviceRefusals": device_refusals,
        "keyBackup": {
            "recoveryCodeBytesHex": hx(&code_bytes),
            "recoveryCodeDisplay": code.display(),
            "recoveryCodeInputs": recovery_code_inputs(&code),
            "hkdfInfoUtf8": "cogra:key-backup:v1",
            "hkdfSaltHex": hx(&hkdf_salt),
            "contentKeyHex": hx(&content_key),
            "aesNonceHex": hx(&aes_nonce),
            "plaintextHex": hx(&plaintext),
            "blobHex": hx(&blob),
            "blobBase64": B64.encode(&blob),
            "uploadProofTagUtf8": "cogra:key-backup-upload:v1",
            "uploadChallengeHex": hx(&upload_challenge),
            "uploadSignatureHex": hx(&upload_signature),
        },
        "deviceLock": device_lock_vectors(&actor_seed),
    })
}

/// The committed cross-language vectors match what this crate derives, so drift fails the build rather than reaching another language.
/// ´claim:vectors:the-committed-vectors-match-what-the-crate-derives´
#[test]
fn exported_vectors_match_the_committed_file() {
    let rendered = format!(
        "{}\n",
        serde_json::to_string_pretty(&build_vectors()).expect("vectors serialize")
    );
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../client-crypto-vectors.json");
    if std::env::var_os("UPDATE_CLIENT_VECTORS").is_some() {
        std::fs::write(&path, rendered).expect("write client-crypto-vectors.json");
        return;
    }
    let committed = std::fs::read_to_string(&path)
        .expect("client-crypto-vectors.json is missing — run `make vectors`");
    assert_eq!(
        committed, rendered,
        "client-crypto-vectors.json is stale — run `make vectors`"
    );
}
