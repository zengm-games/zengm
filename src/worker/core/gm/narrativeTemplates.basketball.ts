/**
 * Banques de templates anglais du fil narratif laya.
 *
 * laya-mlx ne genere pas de texte : il decide (ton, hype, digne d'un article ?).
 * La prose vient d'ici — deterministe, sans hallucination, testable par snapshot.
 * Chaque template recoit des slots deja echappes (liens HTML ZenGM).
 */

export type NarrativeTone = "hyped" | "analytical" | "dramatic";

export type StorySlots = {
	link: string; // lien HTML vers le joueur ou l'equipe vedette
	name: string;
	pts: number;
	trb: number;
	ast: number;
	winnerLink: string;
	winnerName: string;
	loserLink: string;
	loserName: string;
	margin: number;
};

type StoryTemplate = {
	title: (s: StorySlots) => string;
	body: (s: StorySlots) => string;
};

const bigGame: Record<NarrativeTone, StoryTemplate> = {
	hyped: {
		title: (s) => `${s.name} goes off for ${s.pts} points`,
		body: (s) =>
			`${s.link} was untouchable, piling up ${s.pts} points, ${s.trb} rebounds and ${s.ast} assists. "He was in a zone nobody could reach," his coach said afterward.`,
	},
	analytical: {
		title: (s) => `${s.name} drops ${s.pts} points in a clinical display`,
		body: (s) =>
			`A masterclass in shot selection from ${s.link}: ${s.pts} points to go with ${s.trb} boards and ${s.ast} assists. The underlying numbers suggest nights like this are sustainable, not lucky.`,
	},
	dramatic: {
		title: (s) => `${s.name} delivers a statement performance`,
		body: (s) =>
			`When the game hung in the balance, ${s.link} took over, finishing with ${s.pts} points, ${s.trb} rebounds and ${s.ast} assists. Every big shot seemed to land a little harder than the last.`,
	},
};

const tripleDouble: Record<NarrativeTone, StoryTemplate> = {
	hyped: {
		title: (s) => `${s.name} posts a triple-double in style`,
		body: (s) =>
			`${s.link} stuffed the stat sheet: ${s.pts} points, ${s.trb} rebounds and ${s.ast} assists. A performance that showed up in every column of the box score.`,
	},
	analytical: {
		title: (s) => `${s.name} fills every column for a triple-double`,
		body: (s) =>
			`${s.link} reached double digits in points (${s.pts}), rebounds (${s.trb}) and assists (${s.ast}) — the complete statistical footprint of a franchise player.`,
	},
	dramatic: {
		title: (s) => `${s.name} refuses to let his team lose`,
		body: (s) =>
			`${s.link} carried the load in every facet: ${s.pts} points, ${s.trb} rebounds, ${s.ast} assists. By the fourth quarter, there was nothing on the floor he did not touch.`,
	},
};

const bigWin: Record<NarrativeTone, StoryTemplate> = {
	hyped: {
		title: (s) => `${s.winnerName} steamrolls ${s.loserName} by ${s.margin}`,
		body: (s) =>
			`It was never close. ${s.winnerLink} led from start to finish in a ${s.margin}-point demolition, and the home crowd was celebrating long before the final buzzer.`,
	},
	analytical: {
		title: (s) => `${s.winnerName} makes a statement in ${s.margin}-point win`,
		body: (s) =>
			`The final margin of ${s.margin} points matches the run of play. ${s.winnerLink} won every phase of the game, from pace to points in the paint.`,
	},
	dramatic: {
		title: (s) =>
			`${s.loserName} left searching for answers after ${s.margin}-point blowout`,
		body: (s) =>
			`${s.winnerLink} did not just win; they made a point of it. For ${s.loserLink}, tomorrow's film session will not be pleasant.`,
	},
};

const rookieBreakout: Record<NarrativeTone, StoryTemplate> = {
	hyped: {
		title: (s) => `${s.name} announces himself with ${s.pts} points`,
		body: (s) =>
			`The rookie class has a new headliner. ${s.link} dropped ${s.pts} points, and it took the opposing defense half a game to figure out an answer that never came.`,
	},
	analytical: {
		title: (s) => `${s.name} shows why the scouts were right`,
		body: (s) =>
			`${s.link} finished with ${s.pts} points, ${s.trb} rebounds and ${s.ast} assists. The underlying numbers say this is a trajectory, not a hot streak.`,
	},
	dramatic: {
		title: (s) => `${s.name} picks the perfect night to break out`,
		body: (s) =>
			`Nobody saw this coming — except maybe ${s.link} himself. ${s.pts} points in a game his team badly needed. The rookie wall? What rookie wall?`,
	},
};

const playoffsUnderway: Record<NarrativeTone, StoryTemplate> = {
	hyped: {
		title: () => `The playoffs are here, and day one delivered`,
		body: (s) =>
			`Postseason basketball is officially back, and ${s.winnerLink} set the tone early. If day one is any indication, this run will be memorable.`,
	},
	analytical: {
		title: () => `Playoff basketball returns: what day one told us`,
		body: (s) =>
			`The sample size is one game, but ${s.winnerLink}'s ${s.margin}-point statement win fits the season-long data. The bracket is set — now the adjustments begin.`,
	},
	dramatic: {
		title: () => `Every possession counts now: the playoffs are underway`,
		body: (s) =>
			`The margin for error is gone. ${s.winnerLink} drew first blood, and somewhere in ${s.loserName}'s locker room, the message was already clear: lose again, and the season is over.`,
	},
};

export const STORY_TEMPLATES: Record<
	"bigGame" | "tripleDouble" | "bigWin" | "rookieBreakout" | "playoffsUnderway",
	Record<NarrativeTone, StoryTemplate>
> = {
	bigGame,
	tripleDouble,
	bigWin,
	rookieBreakout,
	playoffsUnderway,
};

export const formatStoryText = (
	kind: keyof typeof STORY_TEMPLATES,
	tone: NarrativeTone,
	slots: StorySlots,
): string => {
	const template = STORY_TEMPLATES[kind][tone];
	return `${template.title(slots)}. ${template.body(slots)}`;
};
