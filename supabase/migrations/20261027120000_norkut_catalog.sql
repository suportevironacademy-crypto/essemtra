-- Escola Norkut: catalogo editorial administrado pela VYRON.
CREATE TABLE public.norkut_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.norkut_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.norkut_categories(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '',
  cover_url text,
  banner_url text,
  sort_order integer NOT NULL DEFAULT 0,
  featured boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.norkut_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.norkut_courses(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  sort_order integer NOT NULL DEFAULT 0
);
CREATE TABLE public.norkut_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.norkut_modules(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  video_url text,
  duration_minutes integer NOT NULL DEFAULT 0 CHECK (duration_minutes BETWEEN 0 AND 600),
  sort_order integer NOT NULL DEFAULT 0
);
CREATE INDEX norkut_courses_category_order ON public.norkut_courses(category_id, sort_order);
CREATE INDEX norkut_modules_course_order ON public.norkut_modules(course_id, sort_order);
CREATE INDEX norkut_lessons_module_order ON public.norkut_lessons(module_id, sort_order);
CREATE TRIGGER norkut_courses_updated BEFORE UPDATE ON public.norkut_courses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT ON public.norkut_categories, public.norkut_courses, public.norkut_modules, public.norkut_lessons TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.norkut_categories, public.norkut_courses, public.norkut_modules, public.norkut_lessons TO authenticated;
GRANT ALL ON public.norkut_categories, public.norkut_courses, public.norkut_modules, public.norkut_lessons TO service_role;
ALTER TABLE public.norkut_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.norkut_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.norkut_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.norkut_lessons ENABLE ROW LEVEL SECURITY;

CREATE POLICY norkut_categories_read ON public.norkut_categories FOR SELECT TO authenticated USING (true);
CREATE POLICY norkut_courses_read ON public.norkut_courses FOR SELECT TO authenticated USING (published OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_modules_read ON public.norkut_modules FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.norkut_courses c WHERE c.id = course_id));
CREATE POLICY norkut_lessons_read ON public.norkut_lessons FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.norkut_modules m WHERE m.id = module_id));
CREATE POLICY norkut_categories_admin ON public.norkut_categories FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_courses_admin ON public.norkut_courses FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_modules_admin ON public.norkut_modules FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_lessons_admin ON public.norkut_lessons FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('norkut-media', 'norkut-media', true, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY norkut_media_admin_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'norkut-media' AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_media_admin_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'norkut-media' AND public.has_role(auth.uid(), 'admin')) WITH CHECK (bucket_id = 'norkut-media' AND public.has_role(auth.uid(), 'admin'));
CREATE POLICY norkut_media_admin_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'norkut-media' AND public.has_role(auth.uid(), 'admin'));
