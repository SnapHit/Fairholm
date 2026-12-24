// The ordered system list. Turn loop order per build specification section 6.
import type { System } from './turn'
import { settlementSystem, spoilageSystem } from './settlement'
import { ordersSystem } from './orders'
import { marketSystem } from './market'
import { labourSystem } from './labour'
import { grievanceSystem } from './grievance'
import { rivalsSystem } from './rivals'
import { predecessorsSystem } from './predecessors'
import { fleetSystem } from './fleet'
import { militarySystem } from './military'
import { navalSystem } from './naval'
import { problemsSystem } from './problems'
import { foundingSystem } from './autopilot'
import { diplomacySystem } from './diplomacy'
import { contractsSystem } from './table'
import { wordSystem } from './word'
import { conquestSystem } from './conquest'
import { guideSystem } from './guide'
import { shipSystem } from './ship'
import { findsSystem } from './finds'

export const SYSTEMS: System[] = [
  findsSystem,          // before anything moves: whoever is busy at an old place stays there; and its one card (decision 323)
  shipSystem,           // 1a whoever was woken aboard the ship comes down, and the ship leaves when its year is up (docs/builds/first-forty-turns.md section 6)
  settlementSystem,     // 2 production, 3 consumption, 4 growth, 5 construction
  ordersSystem,         // 6 orders
  contractsSystem,      // 6a standing purchases and payments agreed at the table, before the market sells what is left
  marketSystem,         // 7 market
  labourSystem,         // 8 word and passage
  grievanceSystem,      // 9 grievance
  rivalsSystem,         // 10 rivals
  diplomacySystem,      // 10a what each party makes of the player: ledgers, relations, warnings (build brief, diplomacy and conquest)
  wordSystem,           // 10b word with a deadline, agents, and the rivals' dealings with each other
  predecessorsSystem,   // 11 predecessors
  fleetSystem,          // 12 fleet
  navalSystem,          // 13a naval contact
  militarySystem,       // 13 combat
  conquestSystem,       // 13b the wars: sieges, what is held for the peace, bitterness and risings, and word of peace (build brief, diplomacy and conquest, section 8)
  spoilageSystem,       // 14 spoilage
  problemsSystem,       // 15 what is not working, and since when (DECISIONS.md 192); changes nothing else
  foundingSystem,       // 15a where a settlement could found another: a card only (DECISIONS.md 195)
  guideSystem,          // 15b the goal the player is on, as a card with its step: a card only (DECISIONS.md 289)
]
