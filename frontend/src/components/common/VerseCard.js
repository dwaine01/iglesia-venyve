import React, { useMemo } from 'react';
import { BookOpen } from 'lucide-react';

/* Versículos para levantarse e ir por las almas: evangelismo y consolidación.
 * Texto de la Reina-Valera 1909 (dominio público), tal como está publicada (ortografía de la época: «á»). */
export const VERSES = [
  { ref: 'Marcos 16:15', text: 'Y les dijo: Id por todo el mundo; predicad el evangelio á toda criatura.' },
  { ref: 'Mateo 28:19', text: 'Por tanto, id, y doctrinad á todos los Gentiles, bautizándolos en el nombre del Padre, y del Hijo, y del Espíritu Santo.' },
  { ref: 'Mateo 9:37-38', text: 'A la verdad la mies es mucha, mas los obreros pocos. Rogad, pues, al Señor de la mies, que envíe obreros á su mies.' },
  { ref: 'Mateo 4:19', text: 'Y díceles: Venid en pos de mí, y os haré pescadores de hombres.' },
  { ref: 'Lucas 19:10', text: 'Porque el Hijo del hombre vino á buscar y á salvar lo que se había perdido.' },
  { ref: 'Juan 4:35', text: 'Alzad vuestros ojos, y mirad las regiones, porque ya están blancas para la siega.' },
  { ref: 'Hechos 1:8', text: 'Mas recibiréis la virtud del Espíritu Santo que vendrá sobre vosotros; y me seréis testigos en Jerusalem, y en toda Judea, y Samaria, y hasta lo último de la tierra.' },
  { ref: 'Proverbios 11:30', text: 'El fruto del justo es árbol de vida: y el que prende almas, es sabio.' },
  { ref: 'Isaías 6:8', text: 'Después oí la voz del Señor, que decía: ¿A quién enviaré, y quién nos irá? Entonces respondí yo: Heme aquí, envíame á mí.' },
  { ref: 'Salmos 126:5', text: 'Los que sembraron con lágrimas, con regocijo segarán.' },
  { ref: 'Salmos 126:6', text: 'Irá andando y llorando el que lleva la preciosa simiente; mas volverá á venir con regocijo, trayendo sus gavillas.' },
  { ref: 'Romanos 1:16', text: 'Porque no me avergüenzo del evangelio: porque es potencia de Dios para salud á todo aquel que cree; al Judío primeramente y también al Griego.' },
  { ref: '2 Timoteo 4:2', text: 'Que prediques la palabra; que instes á tiempo y fuera de tiempo; redarguye, reprende, exhorta con toda paciencia y doctrina.' },
  { ref: 'Daniel 12:3', text: 'Y los entendidos resplandecerán como el resplandor del firmamento; y los que enseñan á justicia la multitud, como las estrellas á perpetua eternidad.' },
  { ref: 'Lucas 15:10', text: 'Así os digo que hay gozo delante de los ángeles de Dios por un pecador que se arrepiente.' },
  { ref: 'Gálatas 6:2', text: 'Sobrellevad los unos las cargas de los otros; y cumplid así la ley de Cristo.' },
  { ref: 'Gálatas 6:9', text: 'No nos cansemos, pues, de hacer bien; que á su tiempo segaremos, si no hubiéremos desmayado.' },
  { ref: '1 Tesalonicenses 5:11', text: 'Por lo cual, consolaos los unos á los otros, y edificaos los unos á los otros, así como lo hacéis.' },
  { ref: 'Hechos 2:42', text: 'Y perseveraban en la doctrina de los apóstoles, y en la comunión, y en el partimiento del pan, y en las oraciones.' },
  { ref: 'Hechos 2:47', text: 'Alabando á Dios, y teniendo gracia con todo el pueblo. Y el Señor añadía cada día á la iglesia los que habían de ser salvos.' },
  { ref: '2 Corintios 5:20', text: 'Así que, somos embajadores en nombre de Cristo, como si Dios rogase por medio nuestro; os rogamos en nombre de Cristo: Reconciliaos con Dios.' },
  { ref: 'Juan 20:21', text: 'Entonces les dijo Jesús otra vez: Paz á vosotros; como me envió el Padre, así también yo os envío.' },
  { ref: 'Mateo 5:14', text: 'Vosotros sois la luz del mundo: una ciudad asentada sobre un monte no se puede esconder.' },
  { ref: 'Mateo 5:16', text: 'Así alumbre vuestra luz delante de los hombres, para que vean vuestras obras buenas, y glorifiquen á vuestro Padre que está en los cielos.' },
  { ref: 'Lucas 14:23', text: 'Y dijo el señor al siervo: Ve por los caminos y por los vallados, y fuérzalos á entrar, para que se llene mi casa.' },
  { ref: 'Hebreos 10:24', text: 'Y considerémonos los unos á los otros para provocarnos al amor y á las buenas obras.' },
  { ref: 'Isaías 52:7', text: '¡Cuán hermosos son sobre los montes los pies del que trae alegres nuevas, del que publica la paz, del que trae nuevas del bien, del que publica salud, del que dice á Sión: Tu Dios reina!' },
];

const LAST_KEY = 'venyve.verse.last';

/** Un versículo distinto cada vez que se entra (nunca el mismo dos veces seguidas). */
export function VerseCard({ className = '' }) {
  const verse = useMemo(() => {
    let last = -1;
    try { last = Number(localStorage.getItem(LAST_KEY)); } catch { /* sin almacenamiento */ }
    let index = Math.floor(Math.random() * VERSES.length);
    if (index === last) index = (index + 1) % VERSES.length;
    try { localStorage.setItem(LAST_KEY, String(index)); } catch { /* sin almacenamiento */ }
    return VERSES[index];
  }, []);
  return (
    <figure className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#101D36] via-[#1b2f57] to-[#3b2a12] p-5 text-white shadow-md ${className}`} data-testid="verse-card">
      <BookOpen className="absolute -right-3 -top-3 h-24 w-24 text-white/5" aria-hidden />
      <blockquote className="relative font-['Spectral'] text-lg leading-snug sm:text-xl">«{verse.text}»</blockquote>
      <figcaption className="relative mt-3 flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-[#E9C77B]">{verse.ref}</span>
        <span className="text-[11px] text-white/50">Reina-Valera 1909</span>
      </figcaption>
    </figure>
  );
}
