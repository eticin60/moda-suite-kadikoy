-- 005: Oda Folyosuna Otomatik Borc Ekleme & Kafe Stok Dusumu Triggerlari

CREATE OR REPLACE FUNCTION public.trg_post_order_to_folio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res_id UUID;
BEGIN
  IF NEW.posted_to_folio = TRUE AND NEW.room_id IS NOT NULL AND NEW.reservation_id IS NULL THEN
    SELECT id INTO v_res_id
      FROM public.reservations
     WHERE room_id = NEW.room_id
       AND check_in <= CURRENT_DATE
       AND check_out >= CURRENT_DATE
       AND status NOT IN ('cancelled', 'no_show')
     ORDER BY check_in DESC
     LIMIT 1;

    IF v_res_id IS NOT NULL THEN
      UPDATE public.reservations
         SET folio_extras_total = folio_extras_total + COALESCE(NEW.total_amount, 0),
             updated_at = NOW()
       WHERE id = v_res_id;

      UPDATE public.folio_orders
         SET reservation_id = v_res_id
       WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS after_folio_order_insert ON public.folio_orders;
CREATE TRIGGER after_folio_order_insert
AFTER INSERT ON public.folio_orders
FOR EACH ROW EXECUTE FUNCTION public.trg_post_order_to_folio();

CREATE OR REPLACE FUNCTION public.trg_deduct_cafe_inventory()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv_id UUID;
BEGIN
  IF NEW.menu_item_id IS NOT NULL THEN
    SELECT inventory_id INTO v_inv_id
      FROM public.cafe_menu_items
     WHERE id = NEW.menu_item_id;

    IF v_inv_id IS NOT NULL THEN
      UPDATE public.cafe_inventory
         SET quantity = GREATEST(0, quantity - COALESCE(NEW.quantity, 1)),
             updated_at = NOW()
       WHERE id = v_inv_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS after_folio_order_item_insert ON public.folio_order_items;
CREATE TRIGGER after_folio_order_item_insert
AFTER INSERT ON public.folio_order_items
FOR EACH ROW EXECUTE FUNCTION public.trg_deduct_cafe_inventory();
