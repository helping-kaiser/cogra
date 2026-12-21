# ComposePick · `spec:design:behavior-compose-pick`

ALWAYS the composer carries the door it was opened from: the bottom bar's New post on the tab it stood on, Cite in a new post or Mention in a new post on the surface its menu was opened over, a tag card's compose glyph on the page the card stands on, Open the draft on the feed's Your post didn't land card

WHEN any door into the composer is pressed GIVEN the reader is an applicant -> the snackbar of the surface the door stands on, else the shell's, reads You can post once you're in. AND NEVER the composer opens

WHEN the composer's own address opens GIVEN the reader is an applicant -> the reader lands where app-open lands for them AND the snackbar reads You can post once you're in. AND NEVER the composer opens

ALWAYS leaving the composer before Sign and publish is pressed returns to the surface its door stood on, a menu's sheet closed, from every stage of the wizard

ALWAYS publishing lands where the seal draws it, whichever door opened the composer

ALWAYS the pick step on Android draws one region under the tray with Choose from your gallery and no drop target (jakob 2026-12-04, 2026-12-21)

ALWAYS the first picture in the tray is the cover

WHEN press Choose from your gallery -> the platform's own picker opens AND what is picked there lands in the tray

WHEN the pick step opens -> NEVER the platform's own picker opens by itself (jakob 2026-12-04)

WHEN the platform's own picker is left with nothing picked -> the pick step stands as it was

ALWAYS every tray thumbnail carries its remove control, the cover's included

WHEN tap a tray thumbnail's remove control -> the picture leaves the tray

WHEN tap the cover's remove control -> the cover leaves the tray AND the picture now first is the cover

WHEN a video is picked GIVEN nothing is in the tray -> the video becomes the whole body AND the step stops taking picks

WHEN a picked file breaks a cap or is in a format nothing here reads -> the step says why in a line on its media row AND NEVER a dialog opens AND NEVER a snackbar carries the refusal

WHEN a picked file is judged -> its size and format answer first AND the body's grammar answers second AND one refused file reads one line

WHEN a video is picked GIVEN pictures are in the tray -> the video is refused with A post carries pictures or one video, not both. AND the pictures stay in the tray

WHEN a fresh batch of pictures and a video is picked GIVEN nothing is in the tray -> the pictures are kept AND the video is refused with A post carries pictures or one video, not both.

WHEN a batch from the picker holds more than one video GIVEN nothing is in the tray and the batch holds no picture -> the batch's first video becomes the whole body AND each other video is refused with A post carries one video.

WHEN an eleventh picture is picked -> it is refused with That's more than a post carries — up to ten pictures. AND NEVER a picture is dropped in silence

WHEN a picture is picked -> NEVER the picture uploads before the crop

WHEN press Next GIVEN nothing is picked -> Next stays inert AND NEVER the crop opens AND NEVER a line asks for a pick

WHEN press Next GIVEN the body is one video -> NEVER the clip's length decides whether the cover step comes next

ALWAYS the header back arrow is named Back, never Back a step

WHEN press the header back arrow GIVEN the composer holds something of the author's own -> the wizard leaves for where the composer was opened from AND the draft is kept AND NEVER a dialog asks

WHEN make the platform back gesture GIVEN the composer holds something of the author's own -> the wizard leaves for where the composer was opened from AND the draft is kept AND NEVER a dialog asks

WHEN press the header X GIVEN the composer holds something of the author's own -> the whole flow is left for where the composer was opened from AND the draft is kept AND NEVER a dialog asks

WHEN press the header back arrow, make the platform back gesture or press the header X GIVEN the composer holds nothing of the author's own -> the composer is left for where it was opened from AND nothing is kept AND NEVER a dialog asks

ALWAYS nothing of the author's own is a fresh pick, or only what the composer was opened with — the reference brought by Cite in a new post or Mention in a new post, the tag brought by a tag card's compose glyph

ALWAYS the header X is named Leave GIVEN the composer holds nothing of the author's own, and Leave — your draft is kept once it holds anything

ALWAYS a reference brought by Cite in a new post or Mention in a new post rides the composer unseen until the details stage, and the draft with it once there is one

WHEN tap Write words instead GIVEN the body holds pictures or a clip -> an ask to discard the body opens over the stage AND NEVER the body switches before the ask is answered

WHEN tap Write words instead GIVEN the body is empty -> the words stage opens AND NEVER an ask opens
