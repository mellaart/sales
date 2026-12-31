import { createHash } from "node:crypto";
import { activeContacts, editableRecord, invalidateDirectory } from "@/lib/relation-directory";
import { createLiveResource, deleteLiveContact, updateLiveResource } from "@/lib/smart-trade-relations";

const general = ["company", "email", "phone", "phoneMobile", "phoneWork", "website"];
const contact = ["firstName", "lastNamePrefix", "lastName", "position", "email", "phone", "phoneMobile", "phoneWork"];
const validId = (id: unknown): id is string => typeof id === "string" && /^[1-9]\d{0,15}$/.test(id);
const invalid = { status: 400, error: "Controleer de ingevoerde gegevens." };
const conflict = { status: 409, error: "De gegevens zijn gewijzigd. Sluit het formulier en open het opnieuw." };
const busy = new Set<string>();

export async function editRelation(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid;
  const { relationId, contactId = null, changes, version, action } = input as Record<string, unknown>;
  const adding = contactId === "new";
  if (!validId(relationId) || (contactId !== null && !adding && !validId(contactId))) return invalid;
  if (action !== undefined && (action !== "deleteContact" || !validId(contactId) || changes !== undefined || typeof version !== "string" || !version)) return invalid;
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
  if (busy.has(path)) return adding ? {status:409,error:"Er wordt al een contactpersoon toegevoegd. Controleer de lijst."} : conflict;
  busy.add(path);
  try {
    if (adding) {
      if (!await editableRecord(relationId, null)) return {status:404,error:"Relatie niet beschikbaar."};
      const people = await activeContacts(relationId);
      const ids = new Set(people.map(person => String(person.id)));
      const token = createHash("sha256").update(JSON.stringify([path, [...ids].sort()])).digest("hex");
      const blank = Object.fromEntries(contact.map(key => [key, ""]));
      if (changes === undefined) return {relationId,contactId,version:token,fields:blank};
      if (!patch.firstName && !patch.lastName) return {status:400,error:"Vul een voornaam of achternaam in."};
      const normalized = (value: unknown) => String(value ?? "").trim().replace(/\s+/g," ").toLowerCase();
      const matches = (person: Record<string, unknown>) =>
        ["firstName","lastNamePrefix","lastName","email"].every(key => normalized(person[key]) === normalized(patch[key]));
      if (people.some(matches)) return {status:409,error:"Deze contactpersoon staat al bij deze relatie."};
      if (token !== version) return conflict;
      // Creation must never use the intake upsert, which can overwrite a shared email address.
      const uncertain = {status:409,error:"Toevoegen niet bevestigd. Controleer eerst de contactpersonen bij deze relatie."};
      try {
        await createLiveResource("relations/" + relationId + "/contactpersons", {gender:"", ...blank, ...patch});
        const added = (await activeContacts(relationId)).filter(person =>
          validId(String(person.id)) && !ids.has(String(person.id)) && matches(person));
        if (added.length !== 1) return uncertain;
        const saved = added[0];
        const fields = Object.fromEntries(contact.map(key => [key, String(saved[key] ?? "").trim()]));
        const savedId = String(saved.id);
        const savedPath = "relations/" + relationId + "/contactpersons/" + savedId;
        return {relationId,contactId:savedId,fields,version:createHash("sha256").update(JSON.stringify([savedPath,fields])).digest("hex")};
      } catch {
        return uncertain;
      } finally {
        invalidateDirectory();
      }
    }
    const current = await read(relationId, contactId);
    if (!current) return {status:404,error:"Relatie of contactpersoon niet beschikbaar."};
    if (action === "deleteContact" && validId(contactId)) {
      if (current.version !== version) return conflict;
      const uncertain = {status:409,error:"Verwijderen niet bevestigd. Controleer de contactpersonen bij deze relatie."};
      try {
        await deleteLiveContact(relationId, contactId);
        if ((await activeContacts(relationId)).some(person => String(person.id) === contactId)) return uncertain;
        return {relationId,contactId,version,fields:{},deleted:true};
      } catch {
        return uncertain;
      } finally {
        invalidateDirectory();
      }
    }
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
