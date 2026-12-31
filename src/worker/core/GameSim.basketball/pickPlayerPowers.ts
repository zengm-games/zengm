/**
 * When picking which player on the court does something, how much does his composite rating matter? The relative probability of picking a player is his composite rating to this power. So with a higher power, it's more often one of the best players. These are for the normal way to get each stat. Special situations, like tip-ins, can use something else.
 */
export const PICK_PLAYER_POWERS = {
	blocking: 7,
	fouling: 1.25,
	stealing: 2.5,
	usage: 1.25,
};
