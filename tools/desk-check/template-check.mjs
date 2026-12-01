// Match the workflow's type check against this local checkout, excluding the
// local copy of the very slot we were asked to check.
import { checkWithBase } from './lighthouse.mjs';

export async function runTemplateCheck({ text, itemId, root, catalogueReadback = false }) {
  return checkWithBase(text, { itemId, root, skipId: itemId, catalogueReadback });
}
