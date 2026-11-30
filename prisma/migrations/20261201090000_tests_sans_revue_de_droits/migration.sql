-- Le type de test « Revue de droits » est retiré : les revues de droits ont leur
-- propre module. Les tests déjà créés avec ce type passent en « Autre ».
UPDATE "test_task" SET "test_type" = 'other' WHERE "test_type" = 'access_review';
