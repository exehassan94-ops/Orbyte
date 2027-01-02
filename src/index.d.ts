import type { Buffer } from "node:buffer";
import type { FileHandle } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Readable } from "node:stream";
import type { URLSearchParams } from "node:url";

export type ServerEvent =
  | { type: "connected"; active: number }
  | { type: "disconnected"; active: number; hadError: boolean }
  | { type: "request" | "tls-error" }
  | { type: "parse-error"; status: number }
  | { type: "response"; status: number; durationMs: number }
  | { type: "timeout"; phase: "idle" | "headers" | "body" | "handler" | "write" }
  | { type: "backpressure"; bytes: number };

export interface RequestLimits {
  maxLineBytes?: number;
  maxHeaderBytes?: number;
  maxFields?: number;
  maxBodyBytes?: number;
}

export interface TlsOptions {
  certFile: string;
  keyFile: string;
  handshakeTimeoutMs?: number;
}

export interface ServerOptions {
  onEvent?: (event: Readonly<ServerEvent>) => void | Promise<void>;
  streamBodies?: boolean;
  host?: string;
  port?: number | string;
  env?: boolean | Record<string, string | undefined>;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  maxRequestsPerConnection?: number;
  idleTimeoutMs?: number;
  requestTimeoutMs?: number;
  headerTimeoutMs?: number;
  bodyTimeoutMs?: number;
  handlerTimeoutMs?: number;
  writeTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  limits?: RequestLimits;
  tls?: TlsOptions;
  logConnections?: boolean;
  logger?: {
    info(message: string, ...details: unknown[]): void;
    error(message: string, ...details: unknown[]): void;
  };
}

/** The default byte-mode stream, before a consumer changes its encoding. */
export interface RequestStream extends Readable {
  [Symbol.asyncIterator](): NodeJS.AsyncIterator<Buffer>;
}

type ParamName<Segment extends string> = Segment extends "*" ? "*" :
  Segment extends `*${infer Name}` ? Name : Segment extends `:${infer Name}` ? Name : never;
type ParamNames<Path extends string> = Path extends `${infer Part}/${infer Rest}`
  ? ParamName<Part> | ParamNames<Rest> : ParamName<Path>;

export type RouteParams<Path extends string = string> = Readonly<Record<string, string | undefined>> &
  (Path extends unknown ? Readonly<Record<ParamNames<Path>, string>> : never);

export interface Request<Path extends string = string> {
  method: string;
  authority?: string;
  version: "1.1" | "1.0";
  target: string;
  path: string | null;
  rawQuery: string | null;
  query: URLSearchParams;
  params: RouteParams<Path>;
  /** Frozen on first access. Even Object prototype names are plain cookie keys. */
  readonly cookies: Readonly<Record<string, string | undefined> & Partial<Record<keyof Object, string>>>;
  getCookie(name: string): string | undefined;
  route: string | undefined;
  headers: Map<string, string[]>;
  trailers: Map<string, string[]>;
  /** Undefined during streaming. Otherwise starts as a Buffer. */
  body: unknown;
  /** Single-use decoded bytes for opt-in uploads. Consume before returning. */
  readonly stream?: RequestStream;
  rawBody?: Buffer;
  close: boolean;
  signal: AbortSignal;
  allowedMethods(): string[];
  get(name: string): string | undefined;
  getAll(name: string): string[];
  is(type: string): boolean;
}

/** Shared by cookie and clearCookie. SameSite=None requires Secure. */
export type CookieOptions = {
  httpOnly?: boolean;
  /** Defaults to "/". */
  path?: string;
  domain?: string;
  /** Nonnegative integer milliseconds, rounded down to whole seconds. */
  maxAge?: number;
  expires?: Date;
} & (
  | { secure?: boolean; sameSite?: "strict" | "lax" }
  | { secure: true; sameSite?: "strict" | "lax" | "none" }
);

export type ResponseHeaders = Record<string, string | string[]>;
export interface ResponseOptions {
  status?: number;
  headers?: ResponseHeaders;
  close?: boolean;
}

export interface StreamResponseOptions {
  status?: number;
  headers?: ResponseHeaders;
  /** Exact byte count after UTF-8 encoding. Omit for unknown lengths. */
  length?: number;
}

export interface Response {
  readonly prepared: boolean;
  readonly statusCode: number;
  status(code: number): this;
  setHeader(name: string, value: string): this;
  /** Append a separate Set-Cookie field before preparing the response. */
  cookie(name: string, value: string, options?: CookieOptions): this;
  /** Expire the cookie at the supplied scope, overriding maxAge and expires. */
  clearCookie(name: string, options?: CookieOptions): this;
  send(value?: unknown, options?: ResponseOptions): void;
  text(value: string, options?: ResponseOptions): void;
  html(markup: string, options?: ResponseOptions): void;
  json(value: unknown, options?: ResponseOptions): void;
  binary(bytes: Buffer, type?: string, options?: ResponseOptions): void;
  stream(source: AsyncIterable<string | Uint8Array>, options?: StreamResponseOptions): void;
  empty(options?: ResponseOptions): void;
  redirect(path: string, status?: 301 | 302 | 303 | 307 | 308): void;
  file(handle: FileHandle, length: number, headers?: ResponseHeaders, offset?: number): void;
}

export type Next = (error?: unknown) => Promise<void>;
export type Handler<Path extends string = string> =
  (req: Request<Path>, res: Response, next: Next) => void | Promise<void>;
export type ErrorHandler = (error: unknown, req: Request, res: Response, next: Next) => void | Promise<void>;
export type ErrorPage = (req: Request, res: Response) => void | Promise<void>;

export interface RunningServer {
  readonly address: AddressInfo;
  readonly activeConnections: number;
  close(): Promise<void>;
}

type Route = <Path extends string>(
  path: Path, handler: Handler<NoInfer<Path>>, ...rest: Handler<NoInfer<Path>>[]
) => Application;
type ListeningCallback = (address: AddressInfo) => void | Promise<void>;

export interface Router {
  get: RouterRoute;
  post: RouterRoute;
  put: RouterRoute;
  patch: RouterRoute;
  delete: RouterRoute;
  head: RouterRoute;
  options: RouterRoute;
  /** Run middleware before routes declared after this call. */
  use(handler: Handler, ...rest: Handler[]): this;
  /** Nest another router under a prefix. */
  use(path: string, target: Router | StaticHandler): this;
  use(router: Router): this;
}

type RouterRoute = <Path extends string>(
  path: Path, handler: Handler<NoInfer<Path>>, ...rest: Handler<NoInfer<Path>>[]
) => Router;

export interface Application {
  get: Route;
  post: Route;
  put: Route;
  patch: Route;
  delete: Route;
  head: Route;
  options: Route;
  use(handler: Handler, ...rest: Handler[]): this;
  /** Mount a Router under a prefix. Routes are registered immediately. */
  use(path: string, target: Router | StaticHandler): this;
  use(router: Router): this;
  onError(handler: ErrorHandler, ...rest: ErrorHandler[]): this;
  notFound(render: ErrorPage): this;
  errorPage(status: number, render: ErrorPage): this;
  listen(callback?: ListeningCallback): Promise<RunningServer>;
  listen(port: number | string | undefined, callback?: ListeningCallback): Promise<RunningServer>;
  close(): Promise<void>;
}

export interface StaticHandler {
  (req: Request, res: Response): Promise<void>;
  /** Rescan a trusted public tree after an asset deployment. */
  refresh(): Promise<void>;
}

export function createStaticHandler(root: string, options?: {
  maxFileBytes?: number;
  /** Enable date-based If-Range only when each version has a unique modification second. */
  strongLastModified?: boolean;
  /** Return true only for public, versioned URLs that never change content. */
  immutable?: (path: string, sha256Hex: string) => boolean;
}): Promise<StaticHandler>;
export function createServer(options?: ServerOptions): Application;
export function json(options?: { limit?: number }): Handler;
export function logger(options?: {
  write?: (entry: { method: string; route: string | null }) => void | Promise<void>;
}): Handler;
export function cors(options?: { origins?: "*" | string[]; allowedHeaders?: string[] }): Handler;
/** Create an isolated group of routes and middleware to mount with app.use(path, router). */
export function Router(): Router;
