"use client";

// THE CLIPS THE DEVICE ITSELF STOPPED AND LEFT STOPPED: another app took the
// sound, or the headphones came out (Feed.md:73, FeedCover.md:23,
// FeedCommentShapes.md:11, ReplyMedia.md:13; jakob 2026-12-22). Such a clip
// stands on its frame wearing its play disc, where the device allows autoplay
// too, until it plays again. Android's `DeviceStops`, on the web.
//
// HOW A STOP OF THE DEVICE'S IS TOLD APART. The browser says only `pause`, the
// same event for every cause: the internal pause steps set `paused` at once and
// QUEUE the event (html.spec.whatwg.org, "internal pause steps"). So the event
// can arrive after the app has said something else, and a flag for "the next
// pause is mine" would be read by the wrong one. What is kept instead is the
// app's LAST WORD on the element: play, or pause. A `pause` heard on an element
// the app last told to play, and which stands paused at that moment, is one the
// app did not cause.
//
// Two causes besides the device's leave the app's last word standing at play,
// and both say so on the element: a clip that ran out (`ended`), and a clip
// that failed (`error`). A refused `play()` is neither: it never played, so no
// `pause` is fired at all, and `playback.ts` takes the word back.
//
// WHAT THE PAGE CANNOT TELL. A passing interruption (a call) and a lasting one
// fire the same `pause`. Where the browser resumes the clip by itself it fires
// `play`, and the stop is over with it. A pause from the lock screen's own
// controls or a headset's button looks the same too.
//
// KEPT BY THE CLIP, not by the frame showing it: "the clip has not played
// since" holds through a scroll, a sheet, another tab and a remount.

import { useCallback, useSyncExternalStore } from "react";

// ---- the app's last word on an element --------------------------------------

/** The elements the app last told to play. */
const toldToPlay = new WeakSet<HTMLVideoElement>();

/** The app starts `video`; said just before every `play()`. */
export function tellsPlay(video: HTMLVideoElement): void {
  toldToPlay.add(video);
}

/** The browser refused the start: the app's word is taken back. */
export function takesBackPlay(video: HTMLVideoElement): void {
  toldToPlay.delete(video);
}

/**
 * The app pauses `video`. Every pause of the app's own goes through here, or
 * it is heard as the device's. An element already standing still is left as it
 * is: whatever stopped it has the last word.
 */
export function pauseByApp(video: HTMLVideoElement): void {
  if (video.paused) return;
  toldToPlay.delete(video);
  video.pause();
}

/** A `play` was heard: an element the browser itself resumed plays by the app's leave again. */
export function hearsPlay(video: HTMLVideoElement): void {
  if (!video.paused) toldToPlay.add(video);
}

/** A `pause` was heard: whether the app did not cause it. Answered once per stop. */
export function hearsForeignPause(video: HTMLVideoElement): boolean {
  if (!video.paused || video.ended || video.error || !toldToPlay.has(video)) return false;
  toldToPlay.delete(video);
  return true;
}

// ---- the stopped clips ------------------------------------------------------

/** A clip's identity: its media id, or the player's token for media that is no record's. */
export type ClipKey = string | object;

/**
 * Where a stopped clip last stood: on a list that plays clips by itself, or on
 * a surface the reader opened it on (the detail, the viewer, the stream).
 */
type Stood = "list" | "opened";

const stopped = new Map<ClipKey, Stood>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Whether the device stopped the clip and it has not played since. */
export function isStoppedByDevice(clip: ClipKey): boolean {
  return stopped.has(clip);
}

/** The device stopped the clip, on an `opened` surface or on a list. */
export function stopsByDevice(clip: ClipKey, opened: boolean): void {
  stopped.set(clip, opened ? "opened" : "list");
  emit();
}

/** The clip plays again, or the reader has just asked for it. */
export function playsAgain(clip: ClipKey): void {
  if (stopped.delete(clip)) emit();
}

/**
 * The clip takes its place on a surface. Opening a clip that stood stopped on a
 * list is the reader's own start of it ("the open is the deliberate act",
 * design/readme.md §13), so the stop ends. Coming back to the surface it was
 * stopped ON is no open: the clip was not playing when the reader left, so it
 * stands (PostDetailVideo.md:45, Reel.md:193).
 */
export function takesPlace(clip: ClipKey, opened: boolean): void {
  if (!stopped.has(clip)) return;
  if (!opened) stopped.set(clip, "list");
  else if (stopped.get(clip) === "list") playsAgain(clip);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** {@link isStoppedByDevice}, as a value a component re-renders on. */
export function useStoppedByDevice(clip: ClipKey): boolean {
  const read = useCallback(() => isStoppedByDevice(clip), [clip]);
  return useSyncExternalStore(subscribe, read, () => false);
}

/** Test seam: nothing in the app forgets a stop but the clip playing. */
export function resetDeviceStopsForTests(): void {
  stopped.clear();
}
