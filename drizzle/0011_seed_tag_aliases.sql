INSERT INTO tags (id, kind, name, slug)
SELECT 'a0000000-0000-4000-8000-000000000001', 'body_focus', 'Full Body', 'full-body'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'full body');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'a0000000-0000-4000-8000-000000000003', 'body_focus', 'Upper Body', 'upper-body'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'upper body');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'a0000000-0000-4000-8000-000000000002', 'body_focus', 'Lower Body', 'lower-body'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'lower body');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug, parent_id)
SELECT 'a0000000-0000-4000-8000-000000000004', 'body_focus', 'Hips', 'hips', p.id
FROM tags p
WHERE p.kind = 'body_focus' AND p.normalized_name = 'lower body'
  AND NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'hips');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug, parent_id)
SELECT 'a0000000-0000-4000-8000-000000000005', 'body_focus', 'Hamstrings', 'hamstrings', p.id
FROM tags p
WHERE p.kind = 'body_focus' AND p.normalized_name = 'lower body'
  AND NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'hamstrings');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug, parent_id)
SELECT 'a0000000-0000-4000-8000-000000000006', 'body_focus', 'Shoulders', 'shoulders', p.id
FROM tags p
WHERE p.kind = 'body_focus' AND p.normalized_name = 'upper body'
  AND NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'shoulders');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug, parent_id)
SELECT 'a0000000-0000-4000-8000-000000000007', 'body_focus', 'Neck', 'neck', p.id
FROM tags p
WHERE p.kind = 'body_focus' AND p.normalized_name = 'shoulders'
  AND NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'neck');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'a0000000-0000-4000-8000-000000000008', 'body_focus', 'Core', 'core'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'core');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'a0000000-0000-4000-8000-000000000009', 'body_focus', 'Back', 'back'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'back');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug, parent_id)
SELECT 'a0000000-0000-4000-8000-00000000000a', 'body_focus', 'Hip Flexors', 'hip-flexors', p.id
FROM tags p
WHERE p.kind = 'body_focus' AND p.normalized_name = 'hips'
  AND NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'body_focus' AND normalized_name = 'hip flexors');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'c0000000-0000-4000-8000-000000000001', 'discipline', 'Mobility', 'mobility'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'discipline' AND normalized_name = 'mobility');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000001', 'discipline', 'Yoga', 'yoga'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'discipline' AND normalized_name = 'yoga');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000002', 'discipline', 'Stretching', 'stretching'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'discipline' AND normalized_name = 'stretching');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000003', 'discipline', 'Combination', 'combination'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'discipline' AND normalized_name = 'combination');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'c0000000-0000-4000-8000-000000000002', 'experience_level', 'Beginner', 'beginner'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'experience_level' AND normalized_name = 'beginner');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000004', 'experience_level', 'Intermediate', 'intermediate'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'experience_level' AND normalized_name = 'intermediate');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000005', 'experience_level', 'Advanced', 'advanced'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'experience_level' AND normalized_name = 'advanced');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'c0000000-0000-4000-8000-000000000003', 'equipment', 'Mat', 'mat'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'equipment' AND normalized_name = 'mat');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000006', 'equipment', 'Blocks', 'blocks'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'equipment' AND normalized_name = 'blocks');
--> statement-breakpoint
INSERT INTO tags (id, kind, name, slug)
SELECT 'e0000000-0000-4000-8000-000000000007', 'equipment', 'Strap', 'strap'
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE kind = 'equipment' AND normalized_name = 'strap');
--> statement-breakpoint
INSERT INTO tag_aliases (tag_id, alias)
SELECT t.id, v.alias
FROM (VALUES
  ('body_focus', 'full body', 'full body'),
  ('body_focus', 'upper body', 'upper body'),
  ('body_focus', 'lower body', 'lower body'),
  ('body_focus', 'hips', 'hips'),
  ('body_focus', 'hamstrings', 'hamstring'),
  ('body_focus', 'hamstrings', 'hamstrings'),
  ('body_focus', 'shoulders', 'shoulder'),
  ('body_focus', 'shoulders', 'shoulders'),
  ('body_focus', 'neck', 'neck'),
  ('body_focus', 'core', 'core'),
  ('body_focus', 'core', 'core strength'),
  ('body_focus', 'core', 'abdominal'),
  ('body_focus', 'core', 'abdominals'),
  ('body_focus', 'core', 'abs'),
  ('body_focus', 'back', 'back'),
  ('body_focus', 'hip flexors', 'hip flexor'),
  ('body_focus', 'hip flexors', 'hip flexors'),
  ('discipline', 'mobility', 'mobility'),
  ('discipline', 'yoga', 'yoga'),
  ('discipline', 'stretching', 'stretching'),
  ('discipline', 'combination', 'combination'),
  ('experience_level', 'beginner', 'beginner'),
  ('experience_level', 'intermediate', 'intermediate'),
  ('experience_level', 'advanced', 'advanced'),
  ('equipment', 'mat', 'mat'),
  ('equipment', 'blocks', 'block'),
  ('equipment', 'blocks', 'blocks'),
  ('equipment', 'blocks', 'yoga block'),
  ('equipment', 'blocks', 'yoga blocks'),
  ('equipment', 'strap', 'strap')
) AS v(kind, tag_name, alias)
JOIN tags t ON t.kind = v.kind::tag_kind AND t.normalized_name = lower(v.tag_name)
ON CONFLICT DO NOTHING;
