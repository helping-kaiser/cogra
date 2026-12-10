// A scripted XMLHttpRequest: the test decides when body bytes move, when the
// body has all gone, and when (or whether) an answer comes — which is all the
// request bound reads. Nothing is sent anywhere.

export class FakeXhr extends EventTarget {
  /** Every request made, newest last. */
  static made: FakeXhr[] = [];

  static reset(): void {
    FakeXhr.made = [];
  }

  readonly upload = new EventTarget();
  readyState = 0;
  status = 0;
  statusText = "";
  response: unknown = null;
  responseType = "";
  withCredentials = false;
  method = "";
  url = "";
  readonly headers = new Map<string, string>();
  body: unknown = undefined;
  sends = 0;
  aborted = false;
  private responseHeaders = "";

  constructor() {
    super();
    FakeXhr.made.push(this);
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
    this.readyState = 1;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers.set(name, value);
  }

  send(body?: unknown): void {
    this.body = body;
    this.sends += 1;
  }

  abort(): void {
    this.aborted = true;
    this.readyState = 0;
    this.dispatchEvent(new Event("abort"));
  }

  getAllResponseHeaders(): string {
    return this.responseHeaders;
  }

  /** Some body bytes left. */
  progressUp(): void {
    this.upload.dispatchEvent(new Event("progress"));
  }

  /** The browser handed the last body byte to the network. */
  bodySent(): void {
    this.upload.dispatchEvent(new Event("progress"));
    this.upload.dispatchEvent(new Event("load"));
  }

  /** The answer, whole. */
  answer(status: number, body: string, contentType = "application/json"): void {
    this.status = status;
    this.statusText = status === 200 ? "OK" : "";
    this.responseHeaders = `content-type: ${contentType}\r\n`;
    this.readyState = 2;
    this.dispatchEvent(new Event("readystatechange"));
    this.response = body;
    this.readyState = 4;
    this.dispatchEvent(new Event("readystatechange"));
    this.dispatchEvent(new Event("load"));
    this.dispatchEvent(new Event("loadend"));
  }

  /** The connection went away. */
  fail(): void {
    this.readyState = 4;
    this.dispatchEvent(new Event("error"));
  }
}
