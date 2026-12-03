import { settleTwilioInbound } from '../services/twilio-inbound-settlement.service.js';

export const receiveTwilioMessage = async (req, res) => {
  const result = await settleTwilioInbound({
    flowId: req.params.flowId,
    body: req.body,
  });
  return res.status(result.httpStatus).type('text/xml').send(result.twiml);
};
