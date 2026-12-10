// The suites' XMLHttpRequest for bodies of bytes: it sends through the test
// environment's `fetch` (fetch.ts), as the uploads did before they rode XHR.
//
// jsdom's own XHR reaches msw, but msw reads its multipart body as the string
// "[object FormData]" — the same jsdom/Node split fetch.ts re-encodes around —
// so no GraphQL handler matches an upload. Going through `fetch` keeps that
// re-encoding, the in-flight settling and the runaway guard for uploads too.
// The body counts as sent at once; the request bound's own suites drive XHR
// timing with `fake-xhr.ts` instead.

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
    this.upload.dispatchEvent(new Event("progress"));
    this.upload.dispatchEvent(new Event("load"));
    fetch(this.url, {
      method: this.method,
      headers: this.headers,
      body: body ?? null,
      signal: this.controller.signal,
    }).then(
      async (response) => {
        const text = await response.text();
        this.status = response.status;
        this.statusText = response.statusText;
        let raw = "";
        response.headers.forEach((value, name) => {
          raw += `${name}: ${value}\r\n`;
        });
        this.responseHeaders = raw;
        this.response = text;
        this.readyState = 4;
        this.dispatchEvent(new Event("readystatechange"));
        this.dispatchEvent(new Event("load"));
      },
      () => {
        if (this.controller.signal.aborted) return;
        this.readyState = 4;
        this.dispatchEvent(new Event("error"));
      },
    );
  }
}
