import { openGrantedFile } from '../services/outbound-media-read.service.js';
import { HTTP_STATUS, sendApiError } from '../utils/http-errors.js';
import { buildContentDispositionHeader } from '../utils/http-content-disposition.js';

function applyOutboundFileHeaders(res, file) {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Length', String(file.byteSize));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', buildContentDispositionHeader(file.disposition, file.filename));
}

function handleGrantError(res, error) {
  if (error?.code === 'NOT_FOUND') {
    return sendApiError(res, {
      error: 'NOT_FOUND',
      message: 'Archivo no encontrado',
      status: HTTP_STATUS.NOT_FOUND,
    });
  }
  const expired = error?.message === 'grant_expired';
  return sendApiError(res, {
    error: expired ? 'GRANT_EXPIRED' : 'FORBIDDEN',
    message: expired ? 'El enlace temporal venció' : 'Enlace no válido',
    status: expired ? HTTP_STATUS.GONE : HTTP_STATUS.FORBIDDEN,
  });
}

export async function headOutboundMedia(req, res) {
  if (req.method !== 'HEAD') {
    return sendApiError(res, {
      error: 'METHOD_NOT_ALLOWED',
      message: 'Método no permitido',
      status: HTTP_STATUS.METHOD_NOT_ALLOWED,
    });
  }
  try {
    const file = await openGrantedFile(req.params.token);
    applyOutboundFileHeaders(res, file);
    res.status(HTTP_STATUS.OK).end();
  } catch (error) {
    return handleGrantError(res, error);
  }
}

export async function streamOutboundMedia(req, res) {
  if (req.method !== 'GET') {
    return sendApiError(res, {
      error: 'METHOD_NOT_ALLOWED',
      message: 'Método no permitido',
      status: HTTP_STATUS.METHOD_NOT_ALLOWED,
    });
  }
  try {
    const file = await openGrantedFile(req.params.token);
    applyOutboundFileHeaders(res, file);
    const stream = file.openStream();
    stream.on('error', () => {
      if (!res.headersSent) {
        sendApiError(res, {
          error: 'NOT_FOUND',
          message: 'Archivo no encontrado',
          status: HTTP_STATUS.NOT_FOUND,
        });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  } catch (error) {
    return handleGrantError(res, error);
  }
}
