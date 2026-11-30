-- AlterTable
ALTER TABLE "test_task" ADD COLUMN     "assignee_id" TEXT;

-- AlterTable
ALTER TABLE "system_update" ADD COLUMN     "os_updates" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "security_patch" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updated_by_id" TEXT;

-- AlterTable
ALTER TABLE "equipment" ADD COLUMN     "tech_referent_id" TEXT;

-- CreateIndex
CREATE INDEX "test_task_assignee_id_idx" ON "test_task"("assignee_id");

-- CreateIndex
CREATE INDEX "system_update_updated_by_id_idx" ON "system_update"("updated_by_id");

-- CreateIndex
CREATE INDEX "equipment_tech_referent_id_idx" ON "equipment"("tech_referent_id");

-- AddForeignKey
ALTER TABLE "test_task" ADD CONSTRAINT "test_task_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_update" ADD CONSTRAINT "system_update_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_tech_referent_id_fkey" FOREIGN KEY ("tech_referent_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

