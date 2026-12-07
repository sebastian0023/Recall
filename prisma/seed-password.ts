// Contraseña de todos los usuarios del seed.
// - Desarrollo: SEED_PASSWORD o, si está vacía, la de desarrollo (la del README y del entorno local de Postman).
// - Producción: SEED_PASSWORD es obligatoria. El repositorio es público: con la de desarrollo cualquiera entraría como admin.
// Los errores nombran la variable, nunca su valor
export const DEV_SEED_PASSWORD = "Recall2026!";

export function resolveSeedPassword(vars: NodeJS.ProcessEnv = process.env): string {
    const value = vars.SEED_PASSWORD ?? "";
    if (value && (value.length < 8 || value.length > 72)) {
        throw new Error("SEED_PASSWORD must be between 8 and 72 characters long");
    }
    if (vars.NODE_ENV !== "production") return value || DEV_SEED_PASSWORD;

    if (!value) throw new Error("SEED_PASSWORD is required when NODE_ENV=production");
    if (value === DEV_SEED_PASSWORD) throw new Error("SEED_PASSWORD must not use the development password when NODE_ENV=production");
    if (value.length < 12) throw new Error("SEED_PASSWORD must be at least 12 characters long when NODE_ENV=production");
    return value;
}
