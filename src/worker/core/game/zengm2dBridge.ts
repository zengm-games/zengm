/**
 * Pont ZenGM -> moteur 2D zengm2d, dispatch par sport.
 *
 * Seul le basket dispose d'un moteur 2D. Le dispatch passe par `bySport`, que le
 * build remplace statiquement : les autres sports obtiennent `undefined` et
 * n'embarquent donc pas le moteur dans leur bundle.
 *
 * `play.ts` n'active le moteur 2D que si `g.get("zengm2d")` le demande
 * ("userOnly" pour les matchs des equipes de l'utilisateur, "authoritative"
 * pour toute la ligue) et qu'aucun cas non supporte ne s'applique (match
 * regarde en direct, match force en god mode, fin de match Elam).
 *
 * Asynchrone : la politique de decision (heuristique ou modele entraine, reglage
 * `zengm2dPolicy`) est chargee paresseusement, une seule fois par worker.
 */
import { bySport } from "../../../common/sportFunctions.ts";
import type { GameResults } from "../../../common/types.ts";
import zengm2dResultBasketball, {
	type Zengm2dResultOptions,
} from "./zengm2dBridge.basketball.ts";

export type Zengm2dResultFn = (
	options: Zengm2dResultOptions,
) => Promise<GameResults>;

const zengm2dBridge = bySport<Zengm2dResultFn | undefined>({
	basketball: zengm2dResultBasketball,
	default: undefined,
});

export default zengm2dBridge;
