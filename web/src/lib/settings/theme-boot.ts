// The first-paint rules for the device-local reading choices, shared by the
// server-rendered document head and the client store
// (`device-preference.ts`). Plain constants, so the root layout — a server
// component — reads them as strings rather than as client references.

import { DEVICE_DARK, STREAM_GROUND, STREAM_PATH_PREFIX, STRIP_GROUND } from "./status-bar";

/** Where the device-local theme choice lives (`localStorage`). */
export const THEME_STORAGE_KEY = "cogra.theme";

/** Where the device-local Show exact values choice lives (`localStorage`). */
export const EXACT_VALUES_STORAGE_KEY = "cogra.exactValues";

/**
 * Run in the document head before the first paint, so a chosen theme never
 * flashes the other one and a reader who asked for the digits never sees a
 * frame without them: it reads the two keys and sets the two attributes the
 * stylesheet keys on (`globals.css`). Auto leaves `data-theme` off, where the
 * media query follows the device; geek mode off leaves `data-geek` off, where
 * every `.cg-exact` span stays unpainted (design/readme.md §13, "One markup,
 * two paintings").
 *
 * Then it writes the status bar's colour (`status-bar.ts`) as the document's
 * one theme-color meta: the stream's ground on the stream's own route, else
 * the page's ground for the theme just decided. It runs in a try of its own,
 * so a blocked `localStorage` still leaves a strip that follows the device.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;if(localStorage.getItem(${JSON.stringify(
  EXACT_VALUES_STORAGE_KEY,
)})==="on")document.documentElement.dataset.geek="on"}catch(e){}try{var d=document.documentElement.dataset.theme,k=d==="light"||d==="dark"?d:matchMedia(${JSON.stringify(
  DEVICE_DARK,
)}).matches?"dark":"light",m=document.createElement("meta");m.name="theme-color";m.content=location.pathname.indexOf(${JSON.stringify(
  STREAM_PATH_PREFIX,
)})===0?${JSON.stringify(STREAM_GROUND)}:k==="dark"?${JSON.stringify(
  STRIP_GROUND.dark,
)}:${JSON.stringify(STRIP_GROUND.light)};document.head.appendChild(m)}catch(e){}`;
