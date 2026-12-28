# ReplyCrop · `spec:design:behavior-reply-crop`

ALWAYS every picture a reply or a comment edit takes passes this crop after the platform's picker and before it joins the composer's tray, on both platforms

ALWAYS the crop's frame is the comment's square and never another shape, the frame standing 342 × 342 at 73 below the top of the 390 × 488 stage, between the 24 gutters, the cover crop's square

ALWAYS the crop offers no shape chips and no line under the zoom slider

ALWAYS the crop's frame stands still at the square, and the picture is what moves and zooms under it, on both platforms

ALWAYS the picture outside the frame stays in view under a 45 % black

ALWAYS the stage stands as large as the column allows, its 390 × 488 and the frame inside it being the figures at a 390 column, and never taller than the window leaves once the header, the zoom slider, the strip, Next and their gaps have their place

ALWAYS a stage the window caps keeps its 390 : 488 and stands centred in the column, the frame and the picture scaling with it, and the blocks around it keep their sizes

ALWAYS the stage never stands under 240 high, and under that the page scrolls under the pinned Next

ALWAYS Next is pinned in the foot

ALWAYS the strip of the picked pictures stands under the zoom slider GIVEN more than one picture was picked, the framed picture outlined and the rest at 65 %

ALWAYS no strip stands GIVEN one picture was picked

WHEN drag inside the crop viewport -> the picture moves under the frame AND NEVER the frame moves AND NEVER an edge of the picture comes inside the frame

WHEN pinch inside the crop viewport -> the picture zooms under the frame AND the zoom slider follows AND NEVER the frame changes size

WHEN tap a picture in the strip -> that picture takes the crop viewport for its own framing AND every other picture keeps the framing it was given

WHEN press Next GIVEN the crop was entered from the reply composer -> the composer comes back with the pictures in its tray as their squares AND the pictures' cropped exports start uploading AND NEVER an uncropped picture leaves the device

WHEN press Next GIVEN the crop was entered from a comment edit -> the edit comes back with the pictures on its pictures row as their squares AND the cropped exports of the pictures added or re-framed in this visit start uploading AND NEVER an uncropped picture leaves the device

ALWAYS a crop opened by adding pictures to the reply composer's tray that already holds some takes the new pictures only, and the pictures already in the tray keep the framing they were given

ALWAYS the strip holds every picture of the comment in the edit's order, the pictures the comment already holds and the ones just added, GIVEN the crop was entered from a comment edit

WHEN the crop is reached by adding pictures to a comment's edit -> the strip holds the comment's pictures and the new ones AND the first new picture takes the crop viewport

WHEN the crop is opened from Crop the pictures on a comment's edit -> the first picture takes the crop viewport AND the strip holds every picture of the comment

ALWAYS a picture the comment already holds is framed within its published square, the only part of it that ever left the device, so it can be framed tighter and never wider

ALWAYS the zoom slider's floor is the published square's fill and its ceiling 10× GIVEN the picture in the crop viewport is one the comment already holds

ALWAYS a picture the comment already holds whose framing stands as published is not replaced, and one whose framing changed is a replacement of that picture in the signed edit

ALWAYS a replaced picture rides the comment edit's own record, the comment's new content state, as an added or a removed picture does, staging that record when nothing else has and adding no row and nothing to the count when it is already staged

WHEN press the header back arrow GIVEN the crop was entered from the reply composer -> the composer comes back as it was AND the picked pictures go unused AND NEVER a pick stage opens

WHEN press the header back arrow GIVEN the crop was entered from a comment edit -> the edit comes back as it was before the crop opened AND every picture added and every framing changed in this visit goes unused AND NEVER a pick stage opens

ALWAYS the header back arrow is named Back a step GIVEN the crop was entered from the reply composer

ALWAYS the header back arrow is named Back to the edit GIVEN the crop was entered from a comment edit

WHEN press the header X GIVEN the crop was entered from a reply composer that holds words or pictures -> DiscardConfirm opens, as the reply's own X raises it AND NEVER the reply is discarded before the dialog is answered

WHEN press the header X GIVEN the crop was entered from an empty reply composer -> the reply is left at once for where it was opened from, as the reply's own X leaves it

WHEN press the header X GIVEN the crop was entered from a comment edit changed since it opened -> DiscardConfirm opens, as the edit's own X raises it AND NEVER the edit is discarded before the dialog is answered

WHEN press the header X GIVEN the crop was entered from a comment edit unchanged since it opened -> the edit is left at once, as the edit's own X leaves it

ALWAYS the header X is named Leave — the reply is discarded GIVEN the crop was entered from the reply composer

ALWAYS the header X is named Leave — the edit is discarded GIVEN the crop was entered from a comment edit

ALWAYS a file over its cap or in a format nothing here reads is refused on the composer's media row before the crop, and never reaches the crop

ALWAYS the zoom slider stands under the crop on both platforms, its thumb at the crop's zoom between the fill and 10×

WHEN move the zoom slider -> the picture zooms in place AND NEVER below the fill or past 10×

WHEN press an arrow key GIVEN the crop has focus -> the picture moves 1 % that way AND NEVER past where its edge meets the crop's

WHEN press an arrow key with Shift held GIVEN the crop has focus -> the picture moves 10 % that way AND NEVER past where its edge meets the crop's

ALWAYS a re-framed picture keeps its description (jakob 2026-12-28, answers 142, N)

ALWAYS a picture just added to the comment's edit is framed within the picked original, opened again in the same edit too, its new square taking the earlier export's place as the same added picture and never as a replacement of a published one (jakob 2026-12-28, answers 142, X25)

ALWAYS every thumb of the strip is spoken as Picture N of M, the thumb on the stage by the platform's own selected state and no words of its own (round 90, X28, by the form of FeedGallery.md and ViewerPicture.md)

ALWAYS a picture that holds no framing of its own yet opens in the crop at the fill, centred (round 90, X29)

WHEN a picture the comment already holds is on the stage GIVEN it has not arrived 200ms after it was asked for -> replyCrop.loading reads Loading… centred on the stage AND NEVER a spinner or a skeleton appears (jakob 2026-12-28, P)

WHEN a picture the comment already holds cannot be loaded GIVEN it is on the stage -> replyCrop.fault reads Can't reach the server — this picture can't load right now. in the failure voice, over an outlined replyCrop.fault.retry, centred on the stage (jakob 2026-12-28, P)

WHEN tap replyCrop.fault.retry -> the picture is read again AND replyCrop.fault stands until the read is 200ms late AND replyCrop.loading, reading Loading…, then stands in its place until the answer

ALWAYS the zoom slider rests at the published framing in the disabled register and takes nothing, and the arrow keys take nothing, GIVEN the picture on the stage is one the comment already holds and it has not loaded (jakob 2026-12-28, P)

ALWAYS replyCrop.pictures and replyCrop.next stay live GIVEN a held picture is loading or cannot be loaded, and a picture that never loaded keeps its published framing and is not replaced (jakob 2026-12-28, P)
