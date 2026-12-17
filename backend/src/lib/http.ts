import type { NextFunction, Request, RequestHandler, Response, ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { ZabbixError } from '../zabbix/client';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Encaminha rejeições de handlers async para o errorHandler (Express 4). */
export const ah =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Dados inválidos', details: err.flatten() });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZabbixError) return res.status(502).json({ error: `Zabbix: ${err.message}` });
  console.error(err);
  res.status(500).json({ error: 'Erro interno do servidor' });
};

export function parseIdList(raw: unknown, max = 50): string[] {
  const ids = String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s));
  if (!ids.length) throw new HttpError(400, 'Informe ao menos um itemid válido');
  return [...new Set(ids)].slice(0, max);
}

export const chunk = <T>(arr: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
