import crypto from 'crypto';
import { config } from '../config';

// AES-256-GCM; a chave deriva de APP_SECRET (scrypt). Formato: v1:iv:tag:ciphertext (base64)
const SALT = 'zabbix-dashboard-token-v1';
let key: Buffer | null = null;
const getKey = () => (key ??= crypto.scryptSync(config.appSecret, SALT, 32));

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function decrypt(payload: string): string {
  const [v, iv, tag, data] = payload.split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Token armazenado em formato inválido');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Não foi possível descriptografar o token (APP_SECRET foi alterado?). Salve o token novamente.');
  }
}
