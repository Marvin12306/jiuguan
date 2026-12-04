ALTER TABLE car_rounds
    ADD COLUMN automatically_confirmed boolean NOT NULL DEFAULT false,
    DROP CHECK car_rounds_chk_3,
    ADD CONSTRAINT car_rounds_confirmation_chk CHECK (
        (status = 'confirmed' AND confirmed_at IS NOT NULL
            AND ((automatically_confirmed AND confirmed_by IS NULL)
                OR (NOT automatically_confirmed AND confirmed_by IS NOT NULL)))
        OR (status <> 'confirmed' AND confirmed_at IS NULL AND confirmed_by IS NULL AND NOT automatically_confirmed)
    );
