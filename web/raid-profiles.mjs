// Card subset of data/forever_content.json. The readiness tests check it against the MCP registry.
export const raidProfiles = [
  {
    "name": "Barrow Deeps",
    "level": 60,
    "attunement": {
      "status": "not_required"
    },
    "gates": [
      {
        "faction": "The Watchers",
        "after_bosses": 5,
        "item": "Broach of the Wardens",
        "detail": "Bosses drop fragments for the Broach. Forge it with enough Watchers reputation to open the door after the fifth boss."
      }
    ]
  },
  {
    "name": "Hyjal Summit",
    "level": 60,
    "attunement": {
      "status": "not_required"
    }
  },
  {
    "name": "Onyxia's Lair",
    "level": 60,
    "attunement": {
      "status": "required",
      "item": 16309,
      "item_name": "Drakefire Amulet"
    }
  }
]

export const defaultRaid = raidProfiles.find(raid => raid.attunement.item === 16309)
