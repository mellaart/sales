import { createHash } from "node:crypto";
import { editableRecord, invalidateDirectory } from "@/lib/relation-directory";
import { updateLiveResource } from "@/lib/smart-trade-relations";

const general = ["company", "email", "phone", "phoneMobile", "phoneWork", "website"];
const contact = ["firstName", "lastNamePrefix", "lastName", "position", "email", "phone", "phoneMobile", "phoneWork"];
const validId = (id: unknown): id is string => typeof id === "string" && /^[1-9]\d{0,15}$/.test(id);
const invalid = { status: 400, error: "Controleer de ingevoerde gegevens." };
const conflict = { status: 409, error: "De gegevens zijn gewijzigd. Sluit het formulier en open het opnieuw." };
const busy = new Set<string>();

export async function editRelation(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
  const { relationId, contactId = null, changes, version } = input as Record<string, unknown>;
  if (!validId(relationId) || (contactId !== null && !validId(contactId))) return invalid;
  const keys = contactId ? contact : general;
  const path = "relations/" + relationId + (contactId ? "/contactpersons/" + contactId : "");
  const patch: Record<string, string> = {};
  if (changes !== undefined) {
    if (typeof version !== "string" || !changes || typeof changes !== "object" || Array.isArray(changes)) return invalid;
    for (const [key, value] of Object.entries(changes)) {
      if (!keys.includes(key) || typeof value !== "string" || value.length > 255 || /[\r\n<>]/.test(value)) return invalid;
      const clean = value.trim();
      if (key === "email" && clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return {status:400,error:"Controleer het e-mailadres."};
      if (key === "website" && clean && !/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?:[/?#]\S*)?$/i.test(clean)) return {status:400,error:"Controleer de website."};
      if (key === "company" && !clean) return invalid;
      patch[key] = clean;
    }
    if (!Object.keys(patch).length) return invalid;
  }
  async function read(id: string, person: string | null) {
    const row = await editableRecord(id, person);
    if (!row) return null;
    const fields: Record<string, string> = Object.fromEntries(keys.map(key => [key, String(row[key] ?? "").trim()]));
    const token = createHash("sha256").update(JSON.stringify([path, fields])).digest("hex");
    return { relationId: id, contactId: person, version: token, fields };
  }
  if (busy.has(path)) return conflict;
  busy.add(path);
  try {
    const current = await read(relationId, contactId);
    if (!current) return {status:404,error:"Relatie of contactpersoon niet beschikbaar."};
    if (changes === undefined) return current;
    if (current.version !== version) return conflict;
    const merged = { ...current.fields, ...patch };
    if (contactId && !merged.firstName && !merged.lastName) return invalid;
    try {
      await updateLiveResource(path, patch);
    } finally {
      invalidateDirectory();
    }
    const saved = await read(relationId, contactId);
    if (!saved || Object.keys(patch).some(key => saved.fields[key] !== patch[key])) {
      return {status:409,error:"Opslaan niet bevestigd. Controleer de actuele gegevens."};
    }
    return saved;
  } finally {
    busy.delete(path);
  }
}
