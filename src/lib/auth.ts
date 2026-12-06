/**
 * Utilidades de Autenticación y Encriptación
 * Condominio Laguna Norte - Sistema de Gestión v2
 */

import { db, withRetry, pgQuery } from '@/lib/db';
import { getCachedSession, setCachedSession, invalidateSession, invalidateSessionsForUser } from '@/lib/session-cache';
import { randomBytes, randomInt, createCipheriv, createDecipheriv, createHash, scryptSync } from 'crypto';
import { cookies } from 'next/headers';
import * as bcrypt from 'bcrypt';

// ============================================
// CONFIGURACIÓN
// ============================================

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;

// Clave de encriptación (debe estar en variables de entorno)
const getEncryptionKey = (): Buffer => {
  const secret = process.env.ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET;
  const salt = process.env.ENCRYPTION_SALT || 'condominio-cyj-prod-salt';

  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('ENCRYPTION_KEY (o NEXTAUTH_SECRET) es obligatoria en producción. Configúrala en Vercel.');
    }
    // Solo en desarrollo: usar valor por defecto para no romper el entorno local
    return scryptSync('dev-only-encryption-key-not-for-prod', salt, 32);
  }

  return scryptSync(secret, salt, 32);
};

// Tipo seguro de usuario (sin password hash)
export type SafeUser = {
  id: string;
  email: string;
  nombre: string;
  apellido: string | null;
  rut: string | null;
  telefono: string | null;
  direccion: string | null;
  rol: string;
  permisos: string | null;
  activo: boolean;
  emailVerificado: Date | null;
  ultimoAcceso: Date | null;
  intentosLogin: number;
  bloqueadoHasta: Date | null;
  twoFactorEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

// ============================================
// ENCRIPTACIÓN DE DATOS SENSIBLES
// ============================================

/**
 * Encripta un texto usando AES-256-GCM
 */
export function encrypt(text: string): string {
  if (!text) return '';
  
  try {
    const key = getEncryptionKey();
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag();
    
    // Formato: iv:authTag:encrypted
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
  } catch (error) {
    console.error('Error encrypting data:', error);
    return '';
  }
}

/**
 * Desencripta un texto encriptado con AES-256-GCM
 */
export function decrypt(encryptedData: string): string {
  if (!encryptedData) return '';
  
  try {
    const key = getEncryptionKey();
    const parts = encryptedData.split(':');
    
    if (parts.length !== 3) {
      // Datos no encriptados o formato incorrecto
      return encryptedData;
    }
    
    const [ivHex, authTagHex, encrypted] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  } catch (error) {
    console.error('Error decrypting data:', error);
    return '';
  }
}

/**
 * Hash de un texto (unidireccional)
 */
export function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

// ============================================
// GESTIÓN DE CONTRASEÑAS
// ============================================

const SALT_ROUNDS = 12;

/**
 * Hashea una contraseña usando bcrypt
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Verifica una contraseña contra su hash
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return bcrypt.compare(password, hash);
  } catch (error) {
    console.error('Error verifying password:', error);
    return false;
  }
}

/**
 * Genera una contraseña segura aleatoria usando crypto.randomInt (criptográficamente seguro)
 */
export function generateSecurePassword(length: number = 16): string {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const numbers = '0123456789';
  const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?';
  const allChars = uppercase + lowercase + numbers + symbols;
  
  const securePick = (charset: string): string => charset[randomInt(0, charset.length)];
  
  // Asegurar al menos un carácter de cada tipo
  const required = [
    securePick(uppercase),
    securePick(lowercase),
    securePick(numbers),
    securePick(symbols),
  ];
  
  // Completar el resto
  const remaining: string[] = [];
  for (let i = required.length; i < length; i++) {
    remaining.push(securePick(allChars));
  }
  
  // Mezclar usando Fisher-Yates con crypto.randomInt
  const all = [...required, ...remaining];
  for (let i = all.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [all[i], all[j]] = [all[j], all[i]];
  }
  
  return all.join('');
}

// ============================================
// GESTIÓN DE SESIONES
// ============================================

const SESSION_COOKIE_NAME = 'condominio_session';
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 horas

/**
 * Genera un token de sesión seguro
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Crea una nueva sesión para un usuario
 */
export async function createSession(userId: string, userAgent?: string, ip?: string): Promise<string> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  
  // P19: pg nativo
  await pgQuery(`INSERT INTO "Session" ("id", "userId", "token", "expiresAt", "userAgent", "ip") VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5)`, [userId, token, expiresAt, userAgent || null, ip || null]);
  
  return token;
}

/**
 * Verifica un token de sesión. NO incluye el hash del password en el objeto retornado.
 */
export async function verifySession(token: string): Promise<{ userId: string; user: SafeUser } | null> {
  if (!token) return null;

  // Caché corta (30 s por instancia): evita 1 round-trip a la base en casi
  // todos los requests. Se invalida en logout y en cambios de usuario.
  const cached = getCachedSession(token);
  if (cached) {
    return { userId: cached.userId, user: { ...(cached.user as unknown as SafeUser) } };
  }

  // pg nativo (pool propio) en vez de Prisma+pgbouncer: la misma query baja de
  // ~700ms a ~200ms (1 round-trip) — P17: beneficioso para TODAS las rutas API.
  try {
    const rows = await pgQuery<any>(`
      SELECT s.*, u."id" as u_id, u."email" as u_email, u."nombre" as u_nombre, u."apellido" as u_apellido,
             u."rut" as u_rut, u."telefono" as u_telefono, u."direccion" as u_direccion, u."rol" as u_rol,
             u."permisos" as u_permisos, u."activo" as u_activo, u."emailVerificado" as u_emailVerificado,
             u."ultimoAcceso" as u_ultimoAcceso, u."intentosLogin" as u_intentosLogin, u."bloqueadoHasta" as u_bloqueadoHasta,
             u."twoFactorEnabled" as u_twoFactorEnabled, u."createdAt" as u_createdAt, u."updatedAt" as u_updatedAt
      FROM "Session" s
      JOIN "User" u ON s."userId" = u."id"
      WHERE s."token" = $1 AND s."expiresAt" > NOW()
      LIMIT 1
    `, [token]);

    const sessionRow = rows && rows[0];
    if (!sessionRow) return null;

    // Normalizar permisos: pg deserializa jsonb a objeto, Prisma lo entregaba string
    let permisos: any = sessionRow.u_permisos;
    if (typeof permisos === 'string') {
      try { permisos = JSON.parse(permisos); } catch { permisos = null; }
    }

    const session = {
      userId: sessionRow.userId,
      expiresAt: new Date(sessionRow.expiresAt),
      user: {
        id: sessionRow.u_id,
        email: sessionRow.u_email,
        nombre: sessionRow.u_nombre,
        apellido: sessionRow.u_apellido,
        rut: sessionRow.u_rut,
        telefono: sessionRow.u_telefono,
        direccion: sessionRow.u_direccion,
        rol: sessionRow.u_rol,
        permisos,
        activo: sessionRow.u_activo,
        emailVerificado: sessionRow.u_emailVerificado,
        ultimoAcceso: sessionRow.u_ultimoAcceso,
        intentosLogin: sessionRow.u_intentosLogin,
        bloqueadoHasta: sessionRow.u_bloqueadoHasta ? new Date(sessionRow.u_bloqueadoHasta) : null,
        twoFactorEnabled: sessionRow.u_twoFactorEnabled,
        createdAt: sessionRow.u_createdAt,
        updatedAt: sessionRow.u_updatedAt,
      }
    };

    // Verificar si el usuario está activo
    if (!session.user.activo) {
      await db.session.delete({ where: { token } }).catch(() => {});
      return null;
    }

    // OPTIMIZACIÓN: actualizar ultimoAcceso solo si pasaron 5+ minutos.
    const UPTIME_REFRESH_MS = 5 * 60 * 1000;
    const lastSeen = session.user.ultimoAcceso instanceof Date ? session.user.ultimoAcceso.getTime() : 0;
    if (Date.now() - lastSeen > UPTIME_REFRESH_MS) {
      db.user.update({
        where: { id: session.userId },
        data: { ultimoAcceso: new Date() },
      }).catch((err) => console.error('Error actualizando ultimoAcceso:', err));
    }

    const result = {
      userId: session.userId,
      user: session.user as SafeUser,
    };
    setCachedSession(token, { userId: result.userId, user: result.user as unknown as Record<string, any> });
    return result;
  } catch (e) {
    console.error('[auth] verifySession (pg) falló, usando Prisma:', (e as any).message);
    const result = await verifySessionPrisma(token);
    if (result) setCachedSession(token, { userId: result.userId, user: result.user as unknown as Record<string, any> });
    return result;
  }
}

/** Ruta de respaldo con el motor Prisma (si el pool pg presenta problemas) */
async function verifySessionPrisma(token: string): Promise<{ userId: string; user: SafeUser } | null> {
  // Usar queryRaw en vez de db.session.findUnique (que requiere relaciones)
  // Envuelto en withRetry para reintentar si el pool de conexiones está saturado
  const sessions = await withRetry(() => db.$queryRawUnsafe(`
    SELECT s.*, u."id" as u_id, u."email" as u_email, u."nombre" as u_nombre, u."apellido" as u_apellido,
           u."rut" as u_rut, u."telefono" as u_telefono, u."direccion" as u_direccion, u."rol" as u_rol,
           u."permisos" as u_permisos, u."activo" as u_activo, u."emailVerificado" as u_emailVerificado,
           u."ultimoAcceso" as u_ultimoAcceso, u."intentosLogin" as u_intentosLogin, u."bloqueadoHasta" as u_bloqueadoHasta,
           u."twoFactorEnabled" as u_twoFactorEnabled, u."createdAt" as u_createdAt, u."updatedAt" as u_updatedAt
    FROM "Session" s
    JOIN "User" u ON s."userId" = u."id"
    WHERE s."token" = $1 AND s."expiresAt" > NOW()
    LIMIT 1
  `, token) as any[])

  const sessionRow = sessions[0]
  if (!sessionRow) return null

  const session = {
    userId: sessionRow.userId,
    expiresAt: sessionRow.expiresAt,
    user: {
      id: sessionRow.u_id,
      email: sessionRow.u_email,
      nombre: sessionRow.u_nombre,
      apellido: sessionRow.u_apellido,
      rut: sessionRow.u_rut,
      telefono: sessionRow.u_telefono,
      direccion: sessionRow.u_direccion,
      rol: sessionRow.u_rol,
      permisos: sessionRow.u_permisos,
      activo: sessionRow.u_activo,
      emailVerificado: sessionRow.u_emailVerificado,
      ultimoAcceso: sessionRow.u_ultimoAcceso,
      intentosLogin: sessionRow.u_intentosLogin,
      bloqueadoHasta: sessionRow.u_bloqueadoHasta,
      twoFactorEnabled: sessionRow.u_twoFactorEnabled,
      createdAt: sessionRow.u_createdAt,
      updatedAt: sessionRow.u_updatedAt,
    }
  }
  
  if (!session) return null;
  
  // Verificar expiración
  if (session.expiresAt < new Date()) {
    await db.session.delete({ where: { token } });
    return null;
  }
  
  // Verificar si el usuario está activo
  if (!session.user.activo) {
    await db.session.delete({ where: { token } });
    return null;
  }
  
  // OPTIMIZACIÓN: actualizar ultimoAcceso solo si pasaron 5+ minutos.
  // Antes se actualizaba en TODA request autenticada: 1 write extra que
  // competía por la única conexión del pool (connection_limit=1).
  const UPTIME_REFRESH_MS = 5 * 60 * 1000;
  const lastSeen = session.user.ultimoAcceso instanceof Date ? session.user.ultimoAcceso.getTime() : 0;
  if (Date.now() - lastSeen > UPTIME_REFRESH_MS) {
    db.user.update({
      where: { id: session.userId },
      data: { ultimoAcceso: new Date() },
    }).catch((err) => console.error('Error actualizando ultimoAcceso:', err));
  }
  
  return {
    userId: session.userId,
    user: session.user as SafeUser,
  };
}

/**
 * Elimina una sesión (logout)
 */
export async function deleteSession(token: string): Promise<void> {
  if (token) {
    invalidateSession(token);
    await db.session.deleteMany({ where: { token } });
  }
}

/**
 * Obtiene la sesión actual desde las cookies
 */
/**
 * Tipo de sesión con permisos personalizados del usuario
 */
export type SessionWithPermisos = {
  userId: string;
  user: SafeUser;
  userPermisos: string | null; // Campo `permisos` del DB (JSON con agregar/quitar)
};

export async function getCurrentSession(): Promise<SessionWithPermisos | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  
  if (!token) return null;
  
  const result = await verifySession(token);
  if (!result) return null;
  
  // OPTIMIZACIÓN: el SELECT de verifySession ya hace JOIN con "User" y trae
  // u_permisos, así que NO hace falta re-consultar la DB por los permisos
  // (antes: +1 query en TODAS las llamadas API del sistema).
  return {
    userId: result.userId,
    user: result.user,
    userPermisos: result.user.permisos || null,
  };
}

/**
 * Obtiene el usuario actual de la sesión (sin password hash)
 */
export async function getCurrentUser(): Promise<SafeUser | null> {
  const session = await getCurrentSession();
  return session?.user || null;
}

/**
 * Establece la cookie de sesión
 */
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    // 'strict': la cookie no viaja en navegaciones cross-site (protección CSRF extendida).
    // Efecto esperado: un enlace externo (p. ej. mail) pide re-login una sola vez.
    sameSite: 'strict',
    maxAge: SESSION_DURATION_MS / 1000,
    path: '/',
  });
}

/**
 * Elimina la cookie de sesión
 */
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

// ============================================
// AUTENTICACIÓN DE USUARIOS
// ============================================

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutos

/**
 * Autentica un usuario con email y contraseña
 */
export async function authenticateUser(
  email: string, 
  password: string,
  userAgent?: string,
  ip?: string
): Promise<{ success: boolean; error?: string; token?: string }> {
  // P19: pg nativo (Prisma+pgbouncer encendía el engine en frío: login 5-8s; con pg ~1.5s)
  const users = await pgQuery<any>(`SELECT * FROM "User" WHERE email = $1 LIMIT 1`, [email.toLowerCase()])
  const user = users[0]
  
  // Usuario no encontrado
  if (!user) {
    return { success: false, error: 'Credenciales inválidas' };
  }
  
  // Verificar si está bloqueado (pg entrega timestamps como Date)
  const bloqueado = user.bloqueadoHasta instanceof Date ? user.bloqueadoHasta : (user.bloqueadoHasta ? new Date(user.bloqueadoHasta) : null);
  if (bloqueado && bloqueado > new Date()) {
    const minutosRestantes = Math.ceil((bloqueado.getTime() - Date.now()) / 60000);
    return { 
      success: false, 
      error: `Cuenta bloqueada. Intente nuevamente en ${minutosRestantes} minutos.` 
    };
  }
  
  // Verificar si está activo
  if (!user.activo) {
    return { success: false, error: 'Cuenta desactivada. Contacte al administrador.' };
  }
  
  // Verificar contraseña
  const validPassword = await verifyPassword(password, user.password);
  
  if (!validPassword) {
    // Incrementar intentos fallidos
    const intentos = (user.intentosLogin ?? 0) + 1;
    
    if (intentos >= MAX_LOGIN_ATTEMPTS) {
      // Bloquear cuenta
      await pgQuery(`UPDATE "User" SET "intentosLogin" = $1, "bloqueadoHasta" = $2 WHERE "id" = $3`, [intentos, new Date(Date.now() + LOCKOUT_DURATION_MS), user.id]);
      
      // Registrar en logs
      await logAction(user.id, 'login_blocked', 'User', user.id, null, null, ip, userAgent);
      
      return { 
        success: false, 
        error: 'Demasiados intentos fallidos. Cuenta bloqueada por 15 minutos.' 
      };
    }
    
    await pgQuery(`UPDATE "User" SET "intentosLogin" = $1 WHERE "id" = $2`, [intentos, user.id]);
    
    const intentosRestantes = MAX_LOGIN_ATTEMPTS - intentos;
    return { 
      success: false, 
      error: `Credenciales inválidas. ${intentosRestantes} intentos restantes.` 
    };
  }
  
  // Login exitoso - resetear intentos
  await pgQuery(`UPDATE "User" SET "intentosLogin" = 0, "bloqueadoHasta" = NULL WHERE "id" = $1`, [user.id]);
  
  // Crear sesión
  const token = await createSession(user.id, userAgent, ip);
  
  // Registrar en logs
  await logAction(user.id, 'login', 'User', user.id, null, null, ip, userAgent);
  
  return { success: true, token };
}

// ============================================
// LOGS DE AUDITORÍA
// ============================================

/**
 * Registra una acción en el log de auditoría
 */
export async function logAction(
  userId: string | null,
  accion: string,
  entidad: string,
  entidadId?: string | null,
  datosAntes?: any,
  datosDespues?: any,
  ip?: string,
  userAgent?: string
): Promise<void> {
  try {
    // P19: pg nativo (evita encender el engine Prisma por solo escribir el log)
    await pgQuery(
      `INSERT INTO "LogAuditoria" ("id", "userId", "accion", "entidad", "entidadId", "datosAntes", "datosDespues", "ip", "userAgent", "createdAt")
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
      [
        userId,
        accion,
        entidad,
        entidadId ?? null,
        datosAntes ? JSON.stringify(datosAntes) : null,
        datosDespues ? JSON.stringify(datosDespues) : null,
        ip ?? null,
        userAgent ?? null,
      ]
    );
  } catch (error) {
    console.error('Error logging action:', error);
  }
}

// ============================================
// GESTIÓN DE USUARIOS
// ============================================

/**
 * Obtiene un usuario por ID (con datos desencriptados)
 */
export async function getUserById(id: string) {
  const user = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      nombre: true,
      apellido: true,
      rut: true,
      telefono: true,
      direccion: true,
      rol: true,
      permisos: true,
      activo: true,
      emailVerificado: true,
      ultimoAcceso: true,
      twoFactorEnabled: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  
  if (!user) return null;
  
  // Desencriptar datos sensibles
  return {
    ...user,
    telefono: user.telefono ? decrypt(user.telefono) : null,
    direccion: user.direccion ? decrypt(user.direccion) : null,
  };
}

/**
 * Crea un nuevo usuario
 * Marca cambiarPasswordProximoLogin=true y guarda la contraseña temporal encriptada
 * para que el admin pueda mostrársela al usuario.
 */
export async function createUser(data: {
  email: string;
  nombre: string;
  apellido?: string;
  password: string;
  rut?: string;
  telefono?: string;
  direccion?: string;
  rol?: string;
  creadoPor?: string;
}) {
  // Verificar si el email ya existe
  const existing = await db.user.findUnique({
    where: { email: data.email.toLowerCase() },
  });
  
  if (existing) {
    throw new Error('El email ya está registrado');
  }
  
  // Hashear contraseña
  const hashedPassword = await hashPassword(data.password);
  
  // Encriptar datos sensibles
  const encryptedTelefono = data.telefono ? encrypt(data.telefono) : null;
  const encryptedDireccion = data.direccion ? encrypt(data.direccion) : null;
  // Encriptar la contraseña temporal para que el admin pueda recuperarla y mostrarla
  const encryptedPasswordTemp = encrypt(data.password);
  
  const user = await db.user.create({
    data: {
      email: data.email.toLowerCase(),
      nombre: data.nombre,
      apellido: data.apellido,
      password: hashedPassword,
      rut: data.rut,
      telefono: encryptedTelefono,
      direccion: encryptedDireccion,
      rol: data.rol || 'usuario',
      creadoPor: data.creadoPor,
      // Forzar cambio de contraseña en el primer login
      cambiarPasswordProximoLogin: true,
      passwordTemp: encryptedPasswordTemp,
      lastPasswordChange: new Date(),
      lastPasswordChangeMotivo: 'creacion',
    },
  });
  
  // Registrar en logs
  await logAction(data.creadoPor || null, 'create', 'User', user.id, null, { 
    email: user.email, 
    nombre: user.nombre, 
    rol: user.rol,
    cambiarPasswordProximoLogin: true,
  });
  
  return user;
}

/**
 * Actualiza un usuario
 * Si se incluye `password`, lo hashea y actualiza lastPasswordChange.
 * Opcional `passwordChangeMotivo` para registrar el motivo del cambio.
 * Opcional `clearPasswordTemp` para limpiar la contraseña temporal.
 */
export async function updateUser(
  id: string, 
  data: Partial<{
    nombre: string;
    apellido: string;
    rut: string;
    telefono: string;
    direccion: string;
    rol: string;
    activo: boolean;
    password: string;
    passwordChangeMotivo?: string;
    clearPasswordTemp?: boolean;
    cambiarPasswordProximoLogin?: boolean;
    passwordTemp?: string | null;
  }>,
  updatedBy?: string
) {
  const userBefore = await db.user.findUnique({ where: { id } });
  
  const updateData: any = { ...data };
  
  // Encriptar datos sensibles si vienen en la actualización
  if (data.telefono !== undefined) {
    updateData.telefono = data.telefono ? encrypt(data.telefono) : null;
  }
  if (data.direccion !== undefined) {
    updateData.direccion = data.direccion ? encrypt(data.direccion) : null;
  }
  
  // Hashear contraseña si viene
  if (data.password) {
    updateData.password = await hashPassword(data.password);
    updateData.lastPasswordChange = new Date();
    updateData.lastPasswordChangeMotivo = data.passwordChangeMotivo || 'cambio_voluntario';
    // Solo sobreescribir cambiarPasswordProximoLogin y passwordTemp si el caller
    // no los pasó explícitamente (ej: admin forzando reset de contraseña)
    if (data.cambiarPasswordProximoLogin === undefined) {
      updateData.cambiarPasswordProximoLogin = false;
    }
    if (data.passwordTemp === undefined) {
      updateData.passwordTemp = null; // limpiar la temp
    }
  }
  
  // Limpiar explícitamente la contraseña temporal si se solicita
  if (data.clearPasswordTemp) {
    updateData.passwordTemp = null;
  }
  
  // Remover campos que no son columnas
  delete updateData.passwordChangeMotivo;
  delete updateData.clearPasswordTemp;
  
  const user = await db.user.update({
    where: { id },
    data: updateData,
  });

  // Reflejar cambios de rol/permisos/estado en la caché de sesiones al instante.
  invalidateSessionsForUser(id);

  // Registrar en logs
  await logAction(updatedBy || null, 'update', 'User', id, userBefore, updateData);
  
  return user;
}

/**
 * Elimina un usuario (soft delete)
 */
export async function deleteUser(id: string, deletedBy?: string) {
  const user = await db.user.update({
    where: { id },
    data: { activo: false },
  });

  // Un usuario desactivado no debe seguir usando una sesión cacheada.
  invalidateSessionsForUser(id);

  // Registrar en logs
  await logAction(deletedBy || null, 'delete', 'User', id, user, null);
  
  return user;
}

// ============================================
// VERIFICACIÓN DE PERMISOS
// ============================================

export type Rol = 'admin' | 'supervisor' | 'usuario' | 'personal' | 'auditor' | 'guardia' | 'conserje';

export const PERMISOS_POR_ROL: Record<Rol, string[]> = {
  admin: [
    // Acceso total
    'usuarios.ver', 'usuarios.crear', 'usuarios.editar', 'usuarios.eliminar',
    'residentes.ver', 'residentes.crear', 'residentes.editar', 'residentes.eliminar',
    'propiedades.ver', 'propiedades.crear', 'propiedades.editar', 'propiedades.eliminar',
    'personal.ver', 'personal.crear', 'personal.editar', 'personal.eliminar',
    'proveedores.ver', 'proveedores.crear', 'proveedores.editar', 'proveedores.eliminar',
    'ots.ver', 'ots.crear', 'ots.editar', 'ots.eliminar', 'ots.aprobar',
    'proyectos.ver', 'proyectos.crear', 'proyectos.editar', 'proyectos.eliminar',
    'gastos.ver', 'gastos.crear', 'gastos.editar', 'gastos.eliminar', 'gastos.aprobar',
    'inspecciones.ver', 'inspecciones.crear', 'inspecciones.editar', 'inspecciones.eliminar',
    'activos.ver', 'activos.crear', 'activos.editar', 'activos.eliminar',
    'catalogos.ver', 'catalogos.crear', 'catalogos.editar', 'catalogos.eliminar',
    'centros-costo.ver', 'centros-costo.crear', 'centros-costo.editar', 'centros-costo.eliminar',
    'reportes.ver', 'reportes.exportar',
    'configuracion.ver', 'configuracion.editar',
    'logs.ver',
    'inventario.ver', 'inventario.editar',
    // Rendicion de Gastos
    'rendiciongastos.ver', 'rendiciongastos.crear', 'rendiciongastos.editar', 'rendiciongastos.revisar', 'rendiciongastos.eliminar',
    // Rondas (Control de Rondas)
    'rondas.ver', 'rondas.registrar', 'rondas.crear', 'rondas.editar', 'rondas.eliminar',
    // Solicitudes de Compra — admin tiene TODOS los permisos (ver, crear, editar, eliminar, aprobar ambas etapas, gestionar)
    'solicitudescompra.ver', 'solicitudescompra.crear', 'solicitudescompra.editar', 'solicitudescompra.eliminar', 'solicitudescompra.aprobar_supervisor', 'solicitudescompra.aprobar_admin', 'solicitudescompra.gestionar',
  ],
  supervisor: [
    // Acceso de supervisión
    'usuarios.ver',
    'residentes.ver', 'residentes.crear', 'residentes.editar',
    'propiedades.ver', 'propiedades.editar',
    'personal.ver', 'personal.editar',
    'proveedores.ver',
    'ots.ver', 'ots.crear', 'ots.editar', 'ots.aprobar',
    'proyectos.ver', 'proyectos.editar',
    'gastos.ver', 'gastos.crear', 'gastos.editar',
    'inspecciones.ver', 'inspecciones.crear', 'inspecciones.editar',
    'activos.ver', 'activos.editar',
    'catalogos.ver',
    'centros-costo.ver',
    'reportes.ver', 'reportes.exportar',
    'inventario.ver', 'inventario.editar',
    // Rendicion de Gastos
    'rendiciongastos.ver', 'rendiciongastos.crear', 'rendiciongastos.editar', 'rendiciongastos.revisar',
    // Rondas (Control de Rondas)
    'rondas.ver', 'rondas.registrar',
    // Solicitudes de Compra — supervisor aprueba en primera etapa
    'solicitudescompra.ver', 'solicitudescompra.crear', 'solicitudescompra.editar', 'solicitudescompra.aprobar_supervisor',
  ],
  usuario: [
    // Acceso básico
    'residentes.ver',
    'propiedades.ver',
    'ots.ver', 'ots.crear',
    'inspecciones.ver',
    'activos.ver',
    'catalogos.ver',
    'reportes.ver',
    'inventario.ver',
    // Rendicion de Gastos
    'rendiciongastos.ver', 'rendiciongastos.crear', 'rendiciongastos.editar', 'rendiciongastos.eliminar',
    // Solicitudes de Compra — puede crear y editar
    'solicitudescompra.ver', 'solicitudescompra.crear', 'solicitudescompra.editar',
  ],
  personal: [
    // Solo puede ver OT y modificar progreso
    'ots.ver', 'ots.progreso',
    // Solicitudes de Compra — puede crear y editar
    'solicitudescompra.ver', 'solicitudescompra.crear', 'solicitudescompra.editar',
    // Catálogos (para ver manuales de herramientas)
    'catalogos.ver',
  ],
  auditor: [
    // Solo lectura para auditoría
    'usuarios.ver',
    'residentes.ver',
    'propiedades.ver',
    'personal.ver',
    'proveedores.ver',
    'ots.ver',
    'proyectos.ver',
    'gastos.ver',
    'inspecciones.ver',
    'activos.ver',
    'catalogos.ver',
    'centros-costo.ver',
    'reportes.ver',
    'logs.ver',
    'inventario.ver',
    // Rondas: solo lectura
    'rondas.ver',
    // Solicitudes de Compra: solo lectura
    'solicitudescompra.ver',
  ],
  guardia: [
    // GUARDIA — Solo puede ver el módulo de Rondas y registrar ronda escaneando QR
    'rondas.ver',
    'rondas.registrar',
  ],
  conserje: [
    // CONSERJE — Solo puede ver lecturas de QR de guardias y exportar PDF
    // No puede crear/editar/eliminar ubicaciones QR ni escaneos
    'rondas.ver',
  ],
};

/**
 * Obtiene todos los permisos de un rol, combinados con overrides personalizados del usuario.
 * El campo `permisos` del usuario en DB tiene formato:
 *   { "agregar": ["modulo.ver", ...], "quitar": ["modulo.editar", ...] }
 *
 * Lógica: permisos del rol base + permisos agregados individualmente - permisos quitados individualmente.
 */
export function getPermissions(rol: string, userPermisosOverride?: string | null): string[] {
  const base = PERMISOS_POR_ROL[rol as Rol] || [];
  if (!userPermisosOverride) return [...base];

  try {
    const override = JSON.parse(userPermisosOverride);

    // Formato 1: { agregar: [...], quitar: [...] } — overrides relativos al rol
    if (!Array.isArray(override) && (override.agregar || override.quitar)) {
      const agregar: string[] = Array.isArray(override.agregar) ? override.agregar : [];
      const quitar: string[] = Array.isArray(override.quitar) ? override.quitar : [];
      const combined = [...base, ...agregar];
      const removeSet = new Set(quitar);
      return combined.filter(p => !removeSet.has(p));
    }

    // Formato 2: ["modulo.permiso", ...] — lista explícita de permisos activos (desde UsuariosModule)
    // Compara con los permisos base del rol: los que están en base pero NO en la lista se quitan,
    // los que están en la lista pero NO en base se agregan.
    if (Array.isArray(override)) {
      const overrideSet = new Set(override as string[]);
      // Permisos base que siguen activos + permisos adicionales que no están en base
      const result: string[] = [];
      // Primero: permisos base que el usuario NO ha desactivado
      for (const p of base) {
        if (overrideSet.has(p)) result.push(p);
      }
      // Segundo: permisos adicionales que no están en el rol base
      for (const p of override as string[]) {
        if (!base.includes(p)) result.push(p);
      }
      return result;
    }

    // Formato 3: { "modulo.permiso": true/false } — objeto booleano (legacy init-admin)
    // Ignorar y usar permisos del rol base
    return [...base];
  } catch {
    return [...base];
  }
}

/**
 * Verifica si un usuario tiene un permiso específico.
 * Soporta overrides personalizados por usuario.
 */
export function hasPermission(rol: string, permiso: string, userPermisosOverride?: string | null): boolean {
  const permisos = getPermissions(rol, userPermisosOverride);
  return permisos.includes(permiso);
}
