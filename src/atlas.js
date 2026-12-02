import { sourceLink } from './source-link.js';

const ID = /^l0(?:0[1-9]|[12][0-9]|3[0-3])$/;
const AUTHOR = /^~?[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
const seeds = ['l001', 'l002', 'l003'];

export const isSurveySlot = id => ID.test(id) && !seeds.includes(id);

function isLight(record) {
  return record && typeof record.id === 'string' && ID.test(record.id) &&
    typeof record.name === 'string' && /^[A-Z]{2}$/.test(record.country) &&
    Number.isFinite(record.latitude) && Math.abs(record.latitude) <= 90 &&
    Number.isFinite(record.longitude) && Math.abs(record.longitude) <= 180 &&
    Number.isInteger(record.first_lit) && Number.isFinite(record.height_m) &&
    typeof record.active === 'boolean' && Array.isArray(record.sources) &&
    record.sources.length >= 2 && record.sources.length <= 6 && record.sources.every(sourceLink);
}

async function readJSON(fetcher, url) {
  const response = await fetcher(url);
  if (!response.ok) throw new Error('resource unavailable');
  return response.json();
}

export async function loadAtlas(fetcher = fetch) {
  try {
    const index = await readJSON(fetcher, './lights/index.json');
    if (index?.version !== 1 || !Array.isArray(index.lights) || index.lights.length > 33 ||
        !index.lights.every((light) => isLight(light) && typeof light.author === 'string' && AUTHOR.test(light.author)) ||
        new Set(index.lights.map((light) => light.id)).size !== index.lights.length) {
      throw new Error('invalid atlas index');
    }
    const atlas = { lights: index.lights, fallback: false };
    if (Array.isArray(index.slots)) {
      const filled = new Set(index.lights.map((light) => light.id));
      atlas.slots = index.slots.filter((slot) => slot && isSurveySlot(slot.id) && !filled.has(slot.id) &&
        /^[A-Z]{2}$/.test(slot.country) && typeof slot.name === 'string' &&
        ['starter', 'standard', 'showcase'].includes(slot.tier) &&
        [`thumbs/${slot.id}.svg`, `thumbs/slot-${slot.id}.svg`].includes(slot.preview) &&
        typeof slot.summary === 'string' && typeof slot.effort?.why === 'string' &&
        Number.isInteger(slot.effort.minutes) && ['light', 'standard', 'heavy'].includes(slot.effort.model) &&
        Array.isArray(slot.needs) && slot.needs.every((need) => typeof need === 'string'));
    }
    return atlas;
  } catch {
    const records = await Promise.allSettled(seeds.map(async (id) => {
      const light = await readJSON(fetcher, `./lights/${id}.json`);
      return isLight(light) && light.id === id ? { ...light, author: 'msanchezgrice' } : null;
    }));
    return { lights: records.map((record) => record.value).filter(Boolean), fallback: true };
  }
}

export function selectedEntry(lights, hash) {
  return lights.find((light) => `#${light.id}` === hash) ?? featuredEntry(lights);
}

// Lead with the most fully researched contributed entry: most field notes, then most
// sources; on a tie the newer station wins. Without contributed notes, the first entry.
export function featuredEntry(lights) {
  let best = lights[0] ?? null;
  let score = -1;
  for (const light of lights) {
    if (light.curated || !Array.isArray(light.notes) || !light.notes.length) continue;
    const value = light.notes.length * 10 + light.sources.length;
    if (value >= score) { best = light; score = value; }
  }
  return best;
}
