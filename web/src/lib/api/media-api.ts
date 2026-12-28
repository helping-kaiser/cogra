// The media surface: one asset up, one asset back.
//
// The bytes handed here are already the post's bytes — cropped, downscaled,
// re-encoded to WebP and stripped of metadata on the device (D11, D17) — so
// this layer only names the file and carries the alt text.
//
// THE SINGLE-SHOT PATH OWNS NO RETRY: a picture that fails is retried by the
// composer, per asset, because only the composer knows which of ten pictures
// the reader is still waiting for. THE RESUMABLE PATH DOES retry, per part and
// automatically — a part is small, its retry is invisible, and the alternative
// is asking an author to re-send ninety megabytes because one of a dozen parts
// blinked. The two policies are different because the units are.

import type { ApolloClient } from "@apollo/client";

import {
  AbortMediaUploadDocument,
  BeginMediaUploadDocument,
  CompleteMediaUploadDocument,
  MediaAttachmentStatusDocument,
  UploadMediaDocument,
  type MediaScale,
  type MediaUploadKind,
  type MediaAttachmentStatusQuery,
  type UploadMediaMutation,
} from "@/__generated__/graphql";
import { toHex } from "@/lib/crypto/bytes";
import { graphqlUri } from "@/lib/graphql-uri";
import { watchFreeze } from "@/lib/session/account-freeze";
import { guardAs, settledAs } from "@/lib/session/as-owner";
import { tokenStore } from "@/lib/session/token-store";
import type { AuthGuard } from "@/lib/session/guard";
import { RESUMABLE_THRESHOLD_BYTES } from "@/lib/ui2/media/caps";
import { OUTPUT_TYPE } from "@/lib/media/encode-image";
import { createPartUploader, uploadsOrigin, UploadPartsError, type PartUploader } from "./part-uploader";
import { failed, fetchOutcome, payloadOutcome, success, type Outcome } from "./outcome";

/** The asset as the contract hands it back — the id an attachment then names. */
export type MediaAsset = NonNullable<UploadMediaMutation["uploadMedia"]["media"]>;

/** The same asset, read back mid-poll — `MediaAttachmentStatus`'s own shape. */
export type MediaAttachmentStatus = NonNullable<MediaAttachmentStatusQuery["mediaAttachment"]>;

/**
 * What the device knows about an asset it may attach — what the intent
 * check holds a manifest entry to (intent.ts): the rendition digest it read
 * for the asset at READY, the upload digest it computed over the bytes it
 * sent, and the type the server read them as. Digests are lowercase hex.
 */
export type KnownMedia = {
  readonly digest: string;
  readonly uploadDigest: string;
  readonly mime: string;
};

/**
 * The upload digest: SHA-256 over exactly the bytes about to be sent, after
 * the device's own strip and encode. The server keeps no raw original, so
 * this is the only trace of the author's bytes a re-encode leaves.
 */
export async function uploadDigestOf(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return toHex(new Uint8Array(digest));
}

/**
 * Whether the server recorded the bytes this device sent: its echo of the
 * upload digest against the device's own. A mismatch means the server's
 * strip changed the bytes — or something between the two did — and the
 * asset is never attached.
 */
export function echoes(media: { readonly uploadDigest: string }, device: string): boolean {
  return media.uploadDigest === device;
}

/**
 * Reads one of the viewer's own uploads back — how a caller learns that an
 * asset it uploaded as PROCESSING has become READY (or FAILED). Polled the
 * way `fetchStagedWrite` polls `stagedWrite` (`writes-api.ts`).
 *
 * null: the id names no asset of this session's viewer (unknown id, somebody
 * else's asset, or no session) — the schema's own null, not a refusal.
 */
export async function fetchMediaAttachmentStatus(
  client: ApolloClient,
  id: string,
): Promise<Outcome<MediaAttachmentStatus | null>> {
  const fetched = await fetchOutcome(() =>
    client.query({
      query: MediaAttachmentStatusDocument,
      variables: { id },
      fetchPolicy: "network-only",
    }),
  );
  if (fetched.kind !== "success") return fetched;
  return success(fetched.value.mediaAttachment);
}

/**
 * The digests of assets this viewer already holds, read back by id — what an
 * edit's carried-over placements are checked against, since no gallery read
 * selects them. Only a READY asset is known: an id that answers null (not
 * this viewer's, or gone) or not READY is left out, so the payload
 * expectation names it unknown and the gesture is refused rather than signed
 * over a placement this device cannot state.
 */
export async function fetchKnownMedia(
  client: ApolloClient,
  ids: readonly string[],
): Promise<Outcome<ReadonlyMap<string, KnownMedia>>> {
  const known = new Map<string, KnownMedia>();
  for (const id of new Set(ids)) {
    const read = await fetchMediaAttachmentStatus(client, id);
    if (read.kind !== "success") return read;
    if (read.value !== null && read.value.state === "READY") {
      known.set(id, {
        digest: read.value.digest,
        uploadDigest: read.value.uploadDigest,
        mime: read.value.mimeType,
      });
    }
  }
  return success(known);
}

/**
 * The server is told a filename because a multipart part carries one, and a
 * part with no name reads as a stream of unknown provenance to some parsers.
 * It is generated rather than taken from the picked file: the original name can
 * itself be personal data ("IMG_20260828_ourhouse.jpg"), and nothing downstream
 * reads it — the storage key is server-generated (D2).
 */
export function uploadFilename(type: string = OUTPUT_TYPE): string {
  // The subtype is the extension for both formats this app sends — `webp` and
  // `mp4` — so one derivation covers them and an unknown type still produces a
  // name rather than `upload.undefined`.
  return `upload.${type.split("/")[1] ?? "bin"}`;
}

/**
 * Bytes, and nothing the author typed. The description and a video's cover
 * ride the prepare input's `AttachmentInput` instead, so a picture uploads
 * the moment it is picked and neither half waits on the other.
 *
 * A cover is a fact about where the clip sits rather than about its bytes, so
 * the poster and the video are two ordinary uploads and the placement is what
 * ties them together.
 *
 * `scale` names the parent a clip is headed for, whose cap the server sizes it
 * against — a comment's video cap is half a post's. A picture's cap is the
 * same at either, so a still leaves it out and the server reads POST.
 *
 * `signal` ends the request itself. It rides the operation's `fetchOptions`,
 * which the terminating link puts on the request
 * (https://www.apollographql.com/docs/react/api/link/apollo-link-http) and
 * `boundedFetch` turns into `XMLHttpRequest.abort()`.
 * An aborted upload answers `failed`, as a request no answer reached does, so
 * a caller that aborts one stops listening to it.
 */
export async function uploadMedia(
  client: ApolloClient,
  asset: { blob: Blob; scale?: MediaScale },
  signal?: AbortSignal,
): Promise<Outcome<MediaAsset>> {
  const file = new File([asset.blob], uploadFilename(asset.blob.type), {
    type: asset.blob.type,
  });
  return payloadOutcome(
    () =>
      client.mutate({
        mutation: UploadMediaDocument,
        variables: { input: { file, scale: asset.scale } },
        context: { fetchOptions: { signal } },
      }),
    (data) => data.uploadMedia.userErrors,
    (data) => data.uploadMedia.media,
  );
}

/**
 * What a video needs beyond its bytes, and what a test replaces.
 *
 * The uploader is injectable because everything about the part route that a
 * suite would want to drive — the origin, the token, the clock, the network —
 * lives inside it.
 */
/** A parts run that spent its budget or was refused (`part-uploader.ts`). */
export { UploadPartsError };

export type ResumableDeps = {
  uploader?: PartUploader;
  /** Lowered by a suite so a test-sized file still takes the parts path. */
  thresholdBytes?: number;
};

function defaultUploader(guard: AuthGuard, owner: string | null): PartUploader {
  return createPartUploader({
    origin: uploadsOrigin(graphqlUri()),
    accessToken: () => tokenStore.accessToken(),
    refresh: (staleAccess) => guard.refresh(staleAccess),
    ...(owner === null ? {} : { settle: () => settledAs(guard, owner) }),
    watchFreeze: () => {
      const watch = watchFreeze();
      const account = tokenStore.activeAccountId();
      return (kind) => {
        if (account !== null && account === tokenStore.activeAccountId()) watch.refused(account, kind);
      };
    },
  });
}

/**
 * A video, by whichever of the two paths its size calls for.
 *
 * BELOW THE THRESHOLD IT IS ONE REQUEST. A session is three round trips and a
 * server-side row; for a file that fits in one part it buys nothing, and the
 * single-shot route is the one the rest of the contract already uses.
 *
 * AT OR ABOVE IT, THE PARTS PATH. Begin, parts, complete — with the parts
 * retried individually, which is the whole reason a browser should not send
 * ninety megabytes in one POST it cannot resume.
 *
 * EACH STEP IS GUARDED ON ITS OWN rather than the whole flow: `AuthGuard`
 * replays the block it wraps, and a refresh landing mid-upload must not
 * re-send a file that is most of the way up.
 *
 * THE PARTS PATH IS THE ACCOUNT'S THAT BEGAN IT, every step of it: the server
 * keeps the session under that account, and a tab can change accounts while a
 * long file goes up. No step leaves as another one, nor with a token past its
 * life.
 */
export async function uploadVideo(
  client: ApolloClient,
  guard: AuthGuard,
  asset: { blob: Blob; scale: MediaScale },
  deps: ResumableDeps = {},
): Promise<Outcome<MediaAsset>> {
  const { scale } = asset;
  const threshold = deps.thresholdBytes ?? RESUMABLE_THRESHOLD_BYTES;
  if (asset.blob.size < threshold) {
    return guard.run(() => uploadMedia(client, { blob: asset.blob, scale }));
  }

  // `kind` is VIDEO at every call site: `MediaUploadKind.STILL` is reserved
  // (see media.graphql) and no client names it.
  const kind: MediaUploadKind = "VIDEO";
  const owner = tokenStore.activeAccountId();
  const owned = owner === null ? guard : guardAs(guard, owner);
  const session = await owned.run(() =>
    payloadOutcome(
      () =>
        client.mutate({
          mutation: BeginMediaUploadDocument,
          variables: { declaredBytes: asset.blob.size, kind, scale },
        }),
      (data) => data.beginMediaUpload.userErrors,
      (data) => data.beginMediaUpload.upload,
    ),
  );
  if (session.kind !== "success") return session;

  const opened = session.value;
  const uploader = deps.uploader ?? defaultUploader(guard, owner);
  const failure = await uploader.sendAll(
    opened.id,
    asset.blob,
    opened.partSizeBytes,
    opened.partCount,
  );
  if (failure !== null) {
    // The session is dead the moment the parts are abandoned — a retry from
    // the composer opens a new one — so the parts go back now rather than
    // sitting in the store until the sweep. Android leaves this to a
    // discarded composer; here the id is already in hand. Another account's
    // session cannot give them back, and the sweep does.
    if (tokenStore.activeAccountId() === owner) await abortMediaUpload(client, opened.id);
    return failed(new UploadPartsError(failure));
  }

  // Completion is idempotent by contract, so a lost reply is worth asking
  // again for: the session remembers the asset it made and hands back the
  // same one.
  return owned.run(() =>
    payloadOutcome(
      () =>
        client.mutate({
          mutation: CompleteMediaUploadDocument,
          variables: { uploadId: opened.id },
        }),
      (data) => data.completeMediaUpload.userErrors,
      (data) => data.completeMediaUpload.media,
    ),
  );
}

/**
 * Gives a cancelled session's parts back now rather than at expiry.
 *
 * Fire and forget: a discarded composer is not waiting to hear whether the
 * store let go, and the sweep would do it anyway.
 */
export async function abortMediaUpload(client: ApolloClient, uploadId: string): Promise<void> {
  try {
    await client.mutate({ mutation: AbortMediaUploadDocument, variables: { uploadId } });
  } catch {
    // Nothing to report to: see above.
  }
}
