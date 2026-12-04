-- Add the GLA University community and a small set of clubs.
INSERT INTO public.colleges (
  name,
  short_name,
  university,
  location_city,
  location_state,
  location_country,
  description,
  website,
  is_verified
)
VALUES (
  'GLA University',
  'GLA',
  'GLA University',
  'Mathura',
  'Uttar Pradesh',
  'India',
  'University campus in Mathura, Uttar Pradesh.',
  'https://www.gla.ac.in',
  true
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (
  name,
  slug,
  description,
  short_description,
  category,
  college_id,
  join_policy,
  is_active,
  metadata
)
SELECT
  club.name,
  club.slug,
  club.description,
  club.short_description,
  club.category,
  college.id,
  'open',
  true,
  club.metadata
FROM public.colleges AS college
CROSS JOIN (
  VALUES
    (
      'Coding & Open Source Club',
      'gla-coding-open-source',
      'A GLA University community for learning software development, collaborating on projects, and contributing to open source.',
      'Build software and contribute to open source.',
      'Technology',
      '{"icon":"code","tags":["Programming","Open Source","Projects"]}'::jsonb
    ),
    (
      'AI & Robotics Club',
      'gla-ai-robotics',
      'A GLA University community for exploring artificial intelligence, robotics, and hands-on engineering projects.',
      'Explore AI, robotics, and engineering projects.',
      'Technology',
      '{"icon":"precision_manufacturing","tags":["AI","Robotics","Engineering"]}'::jsonb
    ),
    (
      'Entrepreneurship Club',
      'gla-entrepreneurship',
      'A GLA University community for students interested in developing ideas, learning about startups, and collaborating on ventures.',
      'Develop ideas and learn about startups.',
      'Business',
      '{"icon":"rocket_launch","tags":["Startups","Business","Innovation"]}'::jsonb
    )
) AS club(name, slug, description, short_description, category, metadata)
WHERE college.name = 'GLA University'
ON CONFLICT (slug) DO NOTHING;
