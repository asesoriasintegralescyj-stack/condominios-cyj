/**
 * API para credenciales de Workera.
 * - GET: devuelve credenciales (admin). Lee DB primero, luego env vars.
 * - POST: guarda credenciales en DB (admin) para uso automático en cualquier dispositivo.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSession } from '@/lib/auth';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const KEY_USER = 'workera_api_user';
const KEY_KEY = 'workera_api_key';

async function readCreds() {
  const rows = await db.configuracion.findMany({ where: { clave: { in: [KEY_USER, KEY_KEY] } } });
  const map = Object.fromEntries(rows.map(r => [r.clave, r.valor]));
  const apiUser = (map[KEY_USER] || process.env.WORKERA_API_USER || '').trim();
  const apiKey = (map[KEY_KEY] || process.env.WORKERA_API_KEY || '').trim();
  return { apiUser, apiKey, source: map[KEY_USER] ? 'db' : (process.env.WORKERA_API_USER ? 'env' : 'none') };
}

export async function GET() {
  try {
    const session = await getCurrentSession();
    if (!session) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }
    const { apiUser, apiKey } = await readCreds();
    if (!apiUser || !apiKey) {
      return NextResponse.json({ error: 'Credenciales de Workera no configuradas', configured: false }, { status: 200 });
    }
    return NextResponse.json({ apiUser, apiKey, configured: true, baseUrl: 'https://workera.com/apiClient/v1' });
  } catch (error) {
    console.error('Error obteniendo credenciales Workera:', error);
    return NextResponse.json({ error: 'Error al obtener credenciales' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getCurrentSession();
    if (!session || session.user.rol !== 'admin') {
      return NextResponse.json({ error: 'Solo administrador' }, { status: 403 });
    }
    const body = await request.json();
    const apiUser = String(body?.apiUser || '').trim();
    const apiKey = String(body?.apiKey || '').trim();
    if (!apiUser || !apiKey) return NextResponse.json({ error: 'apiUser y apiKey son requeridos' }, { status: 400 });

    await db.configuracion.upsert({ where: { clave: KEY_USER }, update: { valor: apiUser, descripcion: 'Workera API User' }, create: { clave: KEY_USER, valor: apiUser, descripcion: 'Workera API User' } });
    await db.configuracion.upsert({ where: { clave: KEY_KEY }, update: { valor: apiKey, descripcion: 'Workera API Key' }, create: { clave: KEY_KEY, valor: apiKey, descripcion: 'Workera API Key' } });

    return NextResponse.json({ ok: true, configured: true });
  } catch (error) {
    console.error('Error guardando credenciales Workera:', error);
    return NextResponse.json({ error: 'Error al guardar credenciales' }, { status: 500 });
  }
}
