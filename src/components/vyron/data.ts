import london from "@/assets/london.jpg";
import berlin from "@/assets/berlin.jpg";
import japan from "@/assets/japan.jpg";
import spain from "@/assets/spain.jpg";
import l1 from "@/assets/lesson1.jpg";
import l2 from "@/assets/lesson2.jpg";
import l3 from "@/assets/lesson3.jpg";
import l4 from "@/assets/lesson4.jpg";
import prof from "@/assets/prof.jpg";
import capaIngles from "@/assets/capa-ingles.jpg";
import capaAlemao from "@/assets/capa-alemao.jpg";
import capaEspanhol from "@/assets/capa-espanhol.jpg";
import capaJapones from "@/assets/capa-japones.jpg";
import capaFrances from "@/assets/capa-frances.jpg";
import heroCursos from "@/assets/hero-cursos.jpg";
import { FlagUK, FlagDE, FlagJP, FlagES, FlagFR } from "@/components/vyron/Flags";

export const images = { london, berlin, japan, spain, l1, l2, l3, l4, prof };
export function courseCover(language: string): string {
  const key = language
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return key.includes("ingles") || key === "english"
    ? capaIngles
    : key.includes("alemao") || key === "german"
      ? capaAlemao
      : key.includes("espanhol") || key === "spanish"
        ? capaEspanhol
        : key.includes("japones") || key === "japanese"
          ? capaJapones
          : key.includes("frances") || key === "french"
            ? capaFrances
            : heroCursos;
}

// Visual language catalog only. Enrollment, level and progress come from Supabase.
export const courses = [
  { slug: "ingles", name: "Inglês", img: london, Flag: FlagUK },
  { slug: "alemao", name: "Alemão", img: berlin, Flag: FlagDE },
  { slug: "japones", name: "Japonês", img: japan, Flag: FlagJP },
  { slug: "espanhol", name: "Espanhol", img: spain, Flag: FlagES },
];
export const catalog = [
  ...courses.map((course) => ({ ...course, img: courseCover(course.name) })),
  { slug: "frances", name: "Francês", img: capaFrances, Flag: FlagFR },
];
export const cursosHero = heroCursos;
export const initials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
