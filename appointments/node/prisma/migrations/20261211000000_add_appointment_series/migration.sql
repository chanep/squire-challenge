-- AlterTable
ALTER TABLE "appointments" ADD COLUMN "series_id" UUID;

-- CreateTable
CREATE TABLE "appointment_series" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "staff_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "every_weeks" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointment_series_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appointment_series_shop_id_idx" ON "appointment_series"("shop_id");

-- CreateIndex
CREATE INDEX "appointment_series_staff_id_idx" ON "appointment_series"("staff_id");

-- CreateIndex
CREATE INDEX "appointments_staff_id_status_start_at_end_at_idx" ON "appointments"("staff_id", "status", "start_at", "end_at");

-- CreateIndex
CREATE INDEX "appointments_series_id_start_at_idx" ON "appointments"("series_id", "start_at");

-- AddForeignKey
ALTER TABLE "appointment_series" ADD CONSTRAINT "appointment_series_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_series" ADD CONSTRAINT "appointment_series_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_series" ADD CONSTRAINT "appointment_series_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "appointment_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;
