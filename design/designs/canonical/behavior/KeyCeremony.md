# KeyCeremony · `spec:design:behavior-key-ceremony`

WHEN press Create my key on the applicant's task card GIVEN this browser can hold a key -> KeyCeremony opens

WHEN press Make a new key on the applicant's key-elsewhere card GIVEN this browser can hold a key -> KeyCeremony opens AND the ceremony's end replaces the attached key

WHEN tap the Recovery code row or the Your key row in settings GIVEN an applicant before any key -> KeyCeremony opens

WHEN tap the Recovery code row or the Your key row in settings GIVEN an applicant before any key, in a browser that can't hold a key -> KeyCeremonyUnsupported opens AND NEVER anything is minted

WHEN the key's route /key is opened by its address GIVEN a member who has a key -> what settings' Your key row opens opens, after the same asks that row asks first, AND NEVER KeyCeremony opens

WHEN press Create my key or Make a new key -> the ceremony probes this browser for WebCrypto Ed25519 before anything is minted

WHEN the probe finds no Ed25519 -> KeyCeremonyUnsupported opens in the ceremony's place AND nothing is minted

ALWAYS no key exists until the typed-back code confirms or I accept the risk is pressed

WHEN press Create my recovery code -> the dialog Ready to record your code? opens over the ceremony

WHEN press Not now -> the dialog Continue without a backup? opens over the ceremony AND NEVER the ceremony is skipped

ALWAYS Create my recovery code is the filled button and Not now the outlined one

ALWAYS the header's arrow reads Back

WHEN press the header's back arrow GIVEN the ceremony opened from the applicant's task card -> ApplicantFeed opens with the task card exactly as it was AND nothing is made

WHEN press the header's back arrow GIVEN the ceremony opened from the key-elsewhere card -> ApplicantKeyElsewhere opens with the attached key untouched AND nothing is made

WHEN press the header's back arrow GIVEN the ceremony opened from a key row in settings -> Settings opens AND nothing is made

WHEN attaching the new key is refused because the application was approved meanwhile GIVEN the ceremony opened from the key-elsewhere card -> the ceremony ends AND the feed opens with the member's key-elsewhere card at its head, KeyElsewhere's where the account has a backup and KeyElsewhereNoBackup's where it has none AND NEVER the new key is attached AND NEVER a fault line or Retry stands

WHEN the ceremony's steps find that another tab replaced the account's key while they ran -> the ceremony ends as for an account whose key is attached, the other tab's key standing, AND the reader returns where the ceremony began AND the code road's snackbar answers as RecoveryCode.md has it, the code just written down opening nothing, while the decline road ends silently, as KeyDecline.md has it AND NEVER a line or a Retry answers (jakob 2026-12-09, question 12 and point 7)

WHEN the tab is closed or the app is killed before the new key is attached -> nothing is attached AND the next open shows the task card exactly as it was

ALWAYS the pledge reads Everything you publish is signed with a key that is created on this browser and stays in your hands — CoGra never holds it and can never reissue it. on the web, and says in this app in the app

ALWAYS the page scrolls when its content outgrows the screen at any width or text size, so its action stays within reach
