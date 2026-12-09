import React, { useMemo, useState } from 'react';
import axios from 'axios';
import { ChevronDown, MessageCircle, MessageSquare, Phone, ScrollText } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';

const digits = (value) => (value || '').replace(/\D/g, '');
const whatsappNumber = (value) => { const raw = digits(value); return raw.length === 10 ? `1${raw}` : raw; };
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

// Mensajes listos para enviar. {nombre}: la persona · {yo}: quien escribe · {servicio}: el día que nos visitó.
export const MESSAGE_TEMPLATES = [
  { key: 'first_hello', group: 'Primera vez', title: 'Saludo de primera vez',
    text: 'Hola {nombre}, mi nombre es {yo}, de Casa de Oración Ven y Ve. ¡Mucho gusto y bendiciones! Fue una alegría tenerte con nosotros{servicio}. Espero que tú y tu familia estén muy bien. Solo te escribo para dejarte saber que estoy a tu orden para lo que necesites. Estamos orando por ti y por los tuyos. 🙏' },
  { key: 'first_short', group: 'Primera vez', title: 'Saludo corto',
    text: '¡Hola {nombre}! Soy {yo}, de Casa de Oración Ven y Ve. Gracias por visitarnos{servicio}. Bendiciones para ti y tu familia; aquí estoy para servirte en lo que necesites.' },
  { key: 'first_prayer', group: 'Primera vez', title: 'Me presento y oro por ti',
    text: 'Hola {nombre}, bendiciones. Mi nombre es {yo} y soy parte del equipo de Casa de Oración Ven y Ve. Me dieron el gusto de acompañarte en estos días. ¿Hay algo por lo que te gustaría que oremos por ti o por tu familia? Con gusto lo hacemos.' },
  { key: 'after_no_answer', group: 'Seguimiento', title: 'Te llamé y no te encontré',
    text: 'Hola {nombre}, bendiciones. Soy {yo}, de Casa de Oración Ven y Ve. Te llamé hace un momento para saludarte. ¿A qué hora te queda mejor que te llame? Que tengas un día muy bendecido.' },
  { key: 'how_are_you', group: 'Seguimiento', title: '¿Cómo estás esta semana?',
    text: 'Hola {nombre}, ¿cómo estás? Soy {yo}. Paso a saludarte y a preguntarte cómo te ha ido esta semana. Seguimos orando por ti y por los tuyos. Cualquier cosa que necesites, aquí estoy.' },
  { key: 'prayer_followup', group: 'Seguimiento', title: 'Seguimos orando',
    text: 'Hola {nombre}, bendiciones. Quería contarte que seguimos orando por la petición que nos dejaste. ¿Cómo va todo? Me alegraría saber de ti.' },
  { key: 'after_welcome_party', group: 'Después de la Fiesta de Bienvenida', title: 'Gracias por venir · empezar Mi Conexión con Dios',
    text: 'Hola {nombre}, bendiciones. Soy {yo}, de Casa de Oración Ven y Ve. Gracias por venir a la Fiesta de Bienvenida; me dio mucho gusto verte ayer a ti y a tu familia, y que pudieran conocer la iglesia: quiénes somos, cómo lo hacemos y lo que hacemos. Espero que pasen un feliz día. Me gustaría saber cómo podemos coordinar para empezar juntos el libro «Mi Conexión con Dios». ¿Qué día y hora te quedan mejor?' },
  { key: 'mcd_schedule', group: 'Después de la Fiesta de Bienvenida', title: 'Coordinar el primer encuentro de MCD',
    text: 'Hola {nombre}, ¡bendiciones! Te escribo para coordinar nuestro primer encuentro del libro «Mi Conexión con Dios». Son encuentros cortos, a tu ritmo, en tu casa, en la iglesia o por llamada, como te quede mejor. ¿Qué día de esta semana te funciona?' },
  { key: 'invite_sunday', group: 'Invitación', title: 'Invitación al servicio',
    text: 'Hola {nombre}, bendiciones. Te esperamos este domingo en Casa de Oración Ven y Ve. Sería una alegría verte de nuevo. Si necesitas transporte o tienes alguna pregunta, avísame. ¡Dios te bendiga!' },
  { key: 'invite_welcome_party', group: 'Invitación', title: 'Fiesta de Bienvenida',
    text: 'Hola {nombre}, ¡tengo una invitación especial para ti! Tenemos la Fiesta de Bienvenida para las personas que nos han visitado: un momento para conocernos, compartir y que conozcas más de la iglesia. ¿Te gustaría acompañarnos? Te paso los detalles.' },
  { key: 'invite_cell', group: 'Invitación', title: 'Invitación a una célula',
    text: 'Hola {nombre}, bendiciones. Durante la semana nos reunimos en casas, en grupos pequeños, para orar y compartir la Palabra. Me encantaría invitarte a la célula más cercana a ti. ¿Qué día te queda mejor?' },
];

// Guion para la llamada: ideas de qué decir (no hay que leerlo palabra por palabra).
const CALL_SCRIPT = [
  ['Saluda y preséntate', '«Hola {nombre}, bendiciones. Mi nombre es {yo}, de Casa de Oración Ven y Ve. ¿Cómo estás? ¿Tienes un minutito?»'],
  ['Agradece la visita', '«Te llamo para darte las gracias por visitarnos{servicio}. Fue una alegría tenerte con nosotros.»'],
  ['Pregunta y escucha', '«¿Cómo te sentiste en el servicio? ¿Cómo está tu familia?» Escucha con calma; no hay prisa.'],
  ['Ofrece oración', '«¿Hay algo por lo que podamos orar por ti?» Si dice que sí, ora con la persona en ese momento, corto y con fe.'],
  ['Invita al siguiente paso', 'Invítale al próximo servicio, a la Fiesta de Bienvenida o a la célula más cercana. Pregúntale qué día le queda mejor.'],
  ['Despídete y deja la puerta abierta', '«Estoy a tu orden para lo que necesites. Te escribo por WhatsApp para que tengas mi número. ¡Dios te bendiga!»'],
];

const fill = (text, vars) => text.replace(/\{nombre\}/g, vars.nombre).replace(/\{yo\}/g, vars.yo).replace(/\{servicio\}/g, vars.servicio);

/**
 * Llamar / WhatsApp / mensaje de texto con registro automático («Josué llamó a Miguel», fecha y hora):
 * lo ven su líder, la coordinación y la pastora, y cuenta en su seguimiento y sus estadísticas.
 */
export function ContactActions({ item, onLogged }) {
  const { API, getAuthHeaders, user } = useAuth();
  const [panel, setPanel] = useState('');
  const vars = useMemo(() => ({
    nombre: (item.preferred_name || item.name || '').split(' ')[0] || '',
    yo: (user?.nombre || '').split(' ')[0] || 'tu hermano(a) en Cristo',
    servicio: item.service?.label ? ` en el ${item.service.label.toLowerCase()}` : '',
  }), [item, user]);
  const phone = item.phone;

  const log = (channel, template) => {
    axios.post(`${API}/api/visitors/registrations/${item.registration_id}/contact-log`,
      { channel, template_key: template?.key || null, template_title: template?.title || null }, getAuthHeaders())
      .then((res) => { if (res.data?.logged) { onLogged?.(res.data.entry); toast.success(channel === 'call' ? 'Llamada registrada' : 'Mensaje registrado'); } })
      .catch(() => {});
  };
  const sendWhatsApp = (template) => {
    log('whatsapp', template);
    const text = template ? `?text=${encodeURIComponent(fill(template.text, vars))}` : '';
    window.open(`https://wa.me/${whatsappNumber(phone)}${text}`, '_blank', 'noopener');
  };
  const sendSms = (template) => {
    log('sms', template);
    window.location.href = `sms:${digits(phone)}${template ? `?&body=${encodeURIComponent(fill(template.text, vars))}` : ''}`;
  };

  if (!phone) return <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No dejó teléfono. Pídele a tu líder más datos.</p>;
  const groups = [...new Set(MESSAGE_TEMPLATES.map((t) => t.group))];
  const autoLogs = (item.attempts || []).filter((a) => a.auto).slice(-5).reverse();
  return (
    <div className="space-y-2" data-testid="contact-actions">
      <div className="grid grid-cols-2 gap-2">
        <a href={`tel:${digits(phone)}`} onClick={() => log('call')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid="home-visit-call"><Phone className="h-5 w-5" />Llamar</a>
        <button type="button" onClick={() => setPanel(panel === 'msg' ? '' : 'msg')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-white text-[15px] font-semibold text-emerald-800" data-testid="home-visit-whatsapp"><MessageCircle className="h-5 w-5" />WhatsApp</button>
        <p className="col-span-2 text-center text-sm text-slate-600">{phone}</p>
      </div>
      <button type="button" onClick={() => setPanel(panel === 'script' ? '' : 'script')} className="inline-flex min-h-10 w-full items-center justify-between rounded-xl border border-[#E8E5DE] bg-white px-3 text-sm font-semibold text-[#101D36]" aria-expanded={panel === 'script'} data-testid="call-script-toggle">
        <span className="inline-flex items-center gap-2"><ScrollText className="h-4 w-4 text-[#9A7A2F]" />¿Qué le digo por teléfono?</span><ChevronDown className={`h-4 w-4 transition ${panel === 'script' ? 'rotate-180' : ''}`} />
      </button>
      {panel === 'script' && (
        <ol className="space-y-2 rounded-xl bg-[#F8F6F0] p-3 text-sm text-slate-800" data-testid="call-script">
          {CALL_SCRIPT.map(([title, text], i) => <li key={title}><b>{i + 1}. {title}.</b> {fill(text, vars)}</li>)}
        </ol>
      )}
      {panel === 'msg' && (
        <div className="space-y-2 rounded-xl bg-[#F8F6F0] p-3" data-testid="message-templates">
          <p className="text-sm text-slate-700">Toca un mensaje: se abre WhatsApp con el texto listo para enviar a {vars.nombre}. También puedes escribir el tuyo.</p>
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[#9A7A2F]">{g}</p>
              <div className="space-y-1.5">
                {MESSAGE_TEMPLATES.filter((t) => t.group === g).map((t) => (
                  <div key={t.key} className="rounded-lg border border-[#E8E5DE] bg-white p-2">
                    <p className="text-sm font-semibold text-[#101D36]">{t.title}</p>
                    <p className="mt-0.5 line-clamp-3 text-xs text-slate-600">{fill(t.text, vars)}</p>
                    <div className="mt-1.5 flex gap-2">
                      <button type="button" onClick={() => sendWhatsApp(t)} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</button>
                      <button type="button" onClick={() => sendSms(t)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold"><MessageSquare className="h-3.5 w-3.5" />Mensaje de texto</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <button type="button" onClick={() => sendWhatsApp(null)} className="min-h-10 w-full rounded-lg border border-emerald-600 bg-white text-sm font-semibold text-emerald-800">Abrir WhatsApp sin mensaje (escribo el mío)</button>
        </div>
      )}
      {autoLogs.length > 0 && (
        <ul className="space-y-0.5 text-xs text-slate-600" data-testid="contact-log">
          {autoLogs.map((a) => <li key={a.key}>· {a.by_name || 'Tú'} {a.kind === 'call' ? 'llamó' : a.kind === 'sms' ? 'mandó un mensaje de texto' : 'escribió por WhatsApp'} a {vars.nombre} · {fmtWhen(a.at)}{a.note ? ` · ${a.note.replace('Mensaje: ', '«')}${a.note.startsWith('Mensaje: ') ? '»' : ''}` : ''}</li>)}
        </ul>
      )}
    </div>
  );
}
