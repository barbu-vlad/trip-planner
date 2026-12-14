import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import type { Response } from "express";

/**
 * Global error filter: the frontend has always parsed `{ error: message }`
 * from every non-2xx response, so this preserves that contract for both
 * HttpException subclasses and unexpected errors (500).
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      // Nest wraps `new XException("msg")` as
      // { message: "msg", error: "<StatusName>", statusCode } — the frontend
      // expects the human-readable message, so prefer `message` over the
      // generic status name in `error`.
      let message: unknown = exception.message;
      if (body && typeof body === "object") {
        const b = body as Record<string, unknown>;
        message = b.message ?? b.error ?? exception.message;
      } else if (typeof body === "string") {
        message = body;
      }
      if (Array.isArray(message)) message = message[0];
      res.status(status).json({ error: String(message) });
      return;
    }

    const message = exception instanceof Error ? exception.message : String(exception);
    this.logger.error(message);
    res.status(500).json({ error: message });
  }
}