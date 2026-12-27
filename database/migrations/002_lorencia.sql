ALTER TABLE characters ADD COLUMN IF NOT EXISTS safe_x DOUBLE PRECISION;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS safe_z DOUBLE PRECISION;

UPDATE characters SET map_id = 'lorencia' WHERE map_id = 'aurelia';
UPDATE world_instances SET map_id = 'lorencia' WHERE map_id = 'aurelia';
UPDATE characters SET safe_x = 0, safe_z = 6 WHERE safe_x IS NULL OR safe_z IS NULL;
UPDATE characters SET safe_x = 0, safe_z = 6 WHERE map_id = 'lorencia' AND (safe_x, safe_z) = (0, 0);
