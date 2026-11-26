-- Tabelas da plataforma VYRON
CREATE TABLE public.students (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  course TEXT NOT NULL,
  level TEXT NOT NULL,
  pct INTEGER NOT NULL DEFAULT 0,
  avg NUMERIC(4,1) NOT NULL DEFAULT 0,
  freq INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.rooms (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL,
  level TEXT NOT NULL,
  theme TEXT,
  descr TEXT,
  prof TEXT NOT NULL,
  date_label TEXT NOT NULL DEFAULT 'Hoje',
  time TEXT NOT NULL DEFAULT '19:00',
  seats INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 20 CHECK (capacity > 0),
  live BOOLEAN NOT NULL DEFAULT false,
  custom BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.bookings (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  student_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (room_id, student_key)
);

CREATE TABLE public.assessments (
  id TEXT PRIMARY KEY,
  doc JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.attempts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  student_key TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  score NUMERIC(4,1),
  earned NUMERIC(6,1),
  pending BOOLEAN NOT NULL DEFAULT false,
  feedback TEXT,
  UNIQUE (assessment_id, student_key, seq)
);
CREATE INDEX attempts_assessment_idx ON public.attempts (assessment_id);

-- Acesso via API (Data API)
GRANT SELECT ON public.students TO anon, authenticated;
GRANT SELECT ON public.rooms TO anon, authenticated;
GRANT SELECT ON public.bookings, public.assessments, public.attempts TO authenticated;
GRANT ALL ON public.students, public.rooms, public.bookings, public.assessments, public.attempts TO service_role;

ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Catalogo publico de alunos" ON public.students FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Catalogo publico de salas" ON public.rooms FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Leitura para usuarios autenticados" ON public.bookings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Leitura para usuarios autenticados" ON public.assessments FOR SELECT TO authenticated USING (true);
CREATE POLICY "Leitura para usuarios autenticados" ON public.attempts FOR SELECT TO authenticated USING (true);

-- updated_at automatico
CREATE OR REPLACE FUNCTION public.set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER set_students_updated_at BEFORE UPDATE ON public.students FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_rooms_updated_at BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_assessments_updated_at BEFORE UPDATE ON public.assessments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Dados atuais da plataforma
INSERT INTO public.students (id, name, course, level, pct, avg, freq) VALUES
  ('joao', 'João Silva', 'Inglês', 'Nível 2', 73, 8.4, 92),
  ('maria', 'Maria Souza', 'Inglês', 'Nível 2', 81, 8.9, 96),
  ('pedro', 'Pedro Santos', 'Inglês', 'Nível 1', 28, 6.7, 78),
  ('ana', 'Ana Ribeiro', 'Inglês', 'Nível 3', 64, 7.9, 88),
  ('lucas', 'Lucas Ferreira', 'Inglês', 'Nível 2', 55, 7.2, 84),
  ('carla', 'Carla Mendes', 'Inglês', 'Nível 1', 19, 6.1, 71);

INSERT INTO public.rooms (id, lang, level, prof, date_label, time, seats, capacity, live, custom) VALUES
  ('r1', 'Inglês', 'Nível 2', 'Prof. Carlos Mendes', 'Hoje', '18:00', 10, 20, true, false),
  ('r2', 'Inglês', 'Nível 2', 'Prof. Ana Costa', 'Hoje', '20:00', 12, 20, false, false),
  ('r3', 'Inglês', 'Nível 2', 'Prof. Lucas Oliveira', 'Amanhã', '20:00', 12, 20, false, false),
  ('r4', 'Alemão', 'Nível 1', 'Prof. Juliana Lima', 'Amanhã', '19:00', 8, 20, false, false),
  ('r5', 'Japonês', 'Nível 1', 'Prof. Ricardo Alves', 'Sexta', '21:00', 15, 20, false, false),
  ('r6', 'Inglês', 'Nível 2', 'Prof. Beatriz Nunes', 'Quarta', '19:30', 9, 20, false, false),
  ('r7', 'Inglês', 'Nível 2', 'Prof. Marcos Vinícius', 'Quinta', '20:00', 14, 20, false, false),
  ('r8', 'Inglês', 'Nível 2', 'Prof. Carla Prado', 'Sexta', '11:00', 16, 20, false, false),
  ('r9', 'Inglês', 'Nível 2', 'Prof. Ana Costa', 'Sábado', '10:00', 6, 20, false, false);;
