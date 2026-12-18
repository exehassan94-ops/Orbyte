import type { Buffer } from "node:buffer";
import type { FileHandle } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Readable } from "node:stream";
import type { URLSearchParams } from "node:url";

export interface ServerOptions {
  streamBodies?: boolean;
  host?: string;
  port?: number | string;
  env?: boolean | Record<string, string | undefined>;
  maxConnections?: number;
  maxRequestsPerConnection?: number;
  idleTimeoutMs?: number;
  requestTimeoutMs?: number;
  handlerTimeoutMs?: number;
  writeTimeoutMs?: number;
  shutdownTimeoutMs?: number;
  limits?: {
    maxLineBytes?: number;
    maxHeaderBytes?: number;
    maxFields?: number;
    maxBodyBytes?: number;
  };
  tls?: { certFile: string; keyFile: string; handshakeTimeoutMs?: number };
  logger?: {
    info(message: string, ...details: unknown[]): void;
    error(message: string, ...details: unknown[]): void;
  };
}

export interface Request {
  method: string;
  authority?: string;
  version: "1.1" | "1.0";
  target: string;
  path: string | null;
  rawQuery: string | null;
  query: URLSearchParams;
  params: Record<string, string | undefined>;
  route: string | undefined;
  headers: Map<string, string[]>;
  trailers: Map<string, string[]>;
  /** Undefined during streaming. Otherwise starts as a Buffer. */
  body: unknown;
  /** Single-use decoded bytes for opt-in uploads. Consume before returning. */
  readonly stream?: Readable;
  rawBody?: Buffer;
  close: boolean;
  signal: AbortSignal;
  allowedMethods(): string[];
  get(name: string): string | undefined;
  getAll(name: string): string[];
  is(type: string): boolean;
}

export type ResponseHeaders = Record<string, string | string[]>;
export interface ResponseOptions {
  status?: number;
  headers?: ResponseHeaders;
  close?: boolean;
}

export interface Response {
  readonly prepared: boolean;
  readonly statusCode: number;
  status(code: number): this;
  setHeader(name: string, value: string): this;
  send(value?: unknown, options?: ResponseOptions): void;
  text(value: string, options?: ResponseOptions): void;
  html(markup: string, options?: ResponseOptions): void;
  json(value: unknown, options?: ResponseOptions): void;
  binary(bytes: Buffer, type?: string, options?: ResponseOptions): void;
  empty(options?: ResponseOptions): void;
  redirect(path: string, status?: 301 | 302 | 303 | 307 | 308): void;
  file(handle: FileHandle, length: number, headers?: ResponseHeaders, offset?: number): void;
}

export type Next = (error?: unknown) => Promise<void>;
export type Handler = (req: Request, res: Response, next: Next) => void | Promise<void>;
export type ErrorHandler = (error: unknown, req: Request, res: Response, next: Next) => void | Promise<void>;
export type ErrorPage = (req: Request, res: Response) => void | Promise<void>;

export interface RunningServer {
  readonly address: AddressInfo;
  readonly activeConnections: number;
  close(): Promise<void>;
}

type Route = (path: string, handler: Handler, ...rest: Handler[]) => Application;
type ListeningCallback = (address: AddressInfo) => void | Promise<void>;

export interface Application {
  get: Route;
  post: Route;
  put: Route;
  patch: Route;
  delete: Route;
  head: Route;
  options: Route;
  use(handler: Handler, ...rest: Handler[]): this;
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

export function createStaticHandler(root: string, options?: { maxFileBytes?: number }): Promise<StaticHandler>;
export function createServer(options?: ServerOptions): Application;
export function json(options?: { limit?: number }): Handler;
export function logger(options?: {
  write?: (entry: { method: string; route: string | null }) => void | Promise<void>;
}): Handler;
export function cors(options?: { origins?: "*" | string[]; allowedHeaders?: string[] }): Handler;
