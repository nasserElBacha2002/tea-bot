import whatsappMessageTransport from '../adapters/twilio/whatsapp-message.transport.js';
import { TwilioWhatsAppService } from '../services/twilio-whatsapp.service.js';

export default new TwilioWhatsAppService(whatsappMessageTransport);
