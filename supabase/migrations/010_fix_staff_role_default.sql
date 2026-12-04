-- 010: staff_action_logs.staff_role varsayilan deger ekle (Resepsiyon/Personel PIN islemlerinde NOT NULL hatasini onler)
ALTER TABLE public.staff_action_logs
  ALTER COLUMN staff_role SET DEFAULT 'staff';

-- Mevcut NULL varsa temizle (guvenlik icin)
UPDATE public.staff_action_logs
SET staff_role = 'staff'
WHERE staff_role IS NULL;
