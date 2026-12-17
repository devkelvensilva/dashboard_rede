import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../lib/http';
import { listHosts, listItems, listTriggers } from '../zabbix/queries';
import { getClient } from '../zabbix/service';

const r = Router();

r.get('/hosts', ah(async (req, res) => {
  const search = z.string().max(100).optional().parse(req.query.search);
  res.json(await listHosts(await getClient(), search || undefined));
}));

r.get('/items', ah(async (req, res) => {
  const q = z
    .object({
      hostid: z.string().regex(/^\d+$/).optional(),
      search: z.string().max(100).optional(),
      numeric: z.enum(['0', '1']).optional(),
    })
    .parse(req.query);
  const items = await listItems(await getClient(), {
    hostid: q.hostid,
    search: q.search || undefined,
    numericOnly: q.numeric === '1',
  });
  res.json(items);
}));

r.get('/triggers', ah(async (req, res) => {
  const q = z
    .object({
      hostids: z.string().optional(),
      minSeverity: z.coerce.number().int().min(0).max(5).default(0),
      limit: z.coerce.number().int().min(1).max(200).default(100),
    })
    .parse(req.query);
  const hostids = (q.hostids ?? '').split(',').filter((s) => /^\d+$/.test(s));
  res.json(await listTriggers(await getClient(), { hostids, minSeverity: q.minSeverity, limit: q.limit }));
}));

export default r;
