// The suites' XMLHttpRequest for bodies of bytes: it sends through the test
// environment's `fetch` (fetch.ts), as the uploads did before they rode XHR.
//
// jsdom's own XHR reaches msw, but msw reads its multipart body as the string
// "[object FormData]" — the same jsdom/Node split fetch.ts re-encodes around —
// so no GraphQL handler matches an upload. Going through `fetch` keeps that
// re-encoding, the in-flight settling and the runaway guard for uploads too.
// The body counts as sent at once; the request bound's own suites drive XHR
// timing with `fake-xhr.ts` instead.
//
// A REQUEST NEVER OUTLIVES ITS PAGE. Vitest tears a file's jsdom down after
// its last hook: `window.close()` (jsdom README, "Closing down a jsdom"), and
// the globals the environment lent — `Event` among them — go back to Node's.
// A request still running then once fired its `error` as a Node `Event` at
// this jsdom `EventTarget`, which jsdom refuses with a TypeError: an
// unhandled error after every test had passed (PR 942). So, as a browser
// does when a document goes away (XHR Standard §3.2: the request's fetch is
// terminated), `endPageForTests` — the file's last hook, from setup.ts —
// aborts every request still running, and one sent after it never goes out.
// Neither fires anything: there is no page left to hear it. And the events
// are built from the realm this class's `EventTarget` comes from, never from
// whatever `Event` the global names at the time.

const PageEvent = Event;

const running = new Set<FetchBackedXhr>();
let pageEnded = false;

/** The file's page is gone: every request still running ends, firing nothing. */
export function endPageForTests(): void {
  pageEnded = true;
  for (const xhr of running) xhr.abort();
  running.clear();
}

/** A new file's page (where one worker runs several files without isolation). */
export function beginPageForTests(): void {
  pageEnded = false;
}

export class FetchBackedXhr extends EventTarget {
  readonly upload = new EventTarget();
  readyState = 0;
  status = 0;
  statusText = "";
  response: unknown = null;
  responseType = "";
  withCredentials = false;
  private method = "GET";
  private url = "";
  private readonly headers = new Headers();
  private responseHeaders = "";
  private readonly controller = new AbortController();

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
    this.readyState = 1;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers.append(name, value);
  }

  getAllResponseHeaders(): string {
    return this.responseHeaders;
  }

  abort(): void {
    this.controller.abort(new DOMException("aborted", "AbortError"));
  }

  send(body?: BodyInit | null): void {
    if (pageEnded) return;
    running.add(this);
    this.upload.dispatchEvent(new PageEvent("progress"));
    this.upload.dispatchEvent(new PageEvent("load"));
    // A network error, as XHR reports one; an aborted request reports nothing.
    const failed = () => {
      running.delete(this);
      if (this.controller.signal.aborted) return;
      this.readyState = 4;
      this.dispatchEvent(new PageEvent("error"));
    };
    fetch(this.url, {
      method: this.method,
      headers: this.headers,
      body: body ?? null,
      signal: this.controller.signal,
    }).then(
      async (response) => {
        let text: string;
        try {
          text = await response.text();
        } catch {
          // The body broke off after the headers: the same network error.
          failed();
          return;
        }
        running.delete(this);
        if (this.controller.signal.aborted) return;
        this.status = response.status;
        this.statusText = response.statusText;
        let raw = "";
        response.headers.forEach((value, name) => {
          raw += `${name}: ${value}\r\n`;
        });
        this.responseHeaders = raw;
        this.response = text;
        this.readyState = 4;
        this.dispatchEvent(new PageEvent("readystatechange"));
        this.dispatchEvent(new PageEvent("load"));
      },
      failed,
    );
  }
}
