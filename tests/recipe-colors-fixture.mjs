import {recipeColorKey, rosterCheck} from '../server/recipe-colors.mjs'

export function firstAidCapture(eventTime, material = 2589) {
  const profession = 'First Aid', key = recipeColorKey(profession)
  const recipes = [{id: 3275, name: 'Bandage', item: 1251, min: 1, max: 1, mats: [[material, 1]]}]
  const name = JSON.stringify({rank: 20, colors: 'o', check: rosterCheck(recipes)})
  const record = data => ({eventTime, source: 'general.log', data})
  return {
    [profession]: record({profession, rank: 20, max: 75, count: 1, recipes}),
    [key]: record({profession: key, count: 1, recipes: [{name}]}),
  }
}
