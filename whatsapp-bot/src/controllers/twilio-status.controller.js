import { acknowledgeDeliveryStatus } from '../monitoring/delivery-status.service.js';

export async function receiveDeliveryStatus(req, res) {
  const xml = await acknowledgeDeliveryStatus(req.body || {});
  return res.status(200).type('text/xml').send(xml);
}
