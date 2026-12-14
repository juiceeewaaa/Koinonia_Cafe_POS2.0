/* Snacks used to have 12oz/16oz sizes; they now have one price, stored as size "Regular". */
const isSnack = (menu, id) => (menu || []).some(m => m.id === id && m.sn);

// Moves a snack's saved 12oz recipe to "Regular" (the 16oz one is kept for voiding old sales).
function moveSnackRecipes(menu, rec) {
  if (!rec) return;
  for (const m of menu || []) {
    const old = rec[m.id + '|12oz'];
    if (!m.sn || !old) continue;
    if (!rec[m.id + '|Regular']) rec[m.id + '|Regular'] = old;
    delete rec[m.id + '|12oz'];
  }
}

// Recipe for a sold line, including snack sales recorded as 12oz before the change.
function recipeFor(menu, rec, it) {
  if (!rec) return null;
  return rec[it.id + '|' + it.z] || (it.z === '12oz' && isSnack(menu, it.id) ? rec[it.id + '|Regular'] : null);
}

module.exports = { moveSnackRecipes, recipeFor };
