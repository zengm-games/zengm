import { helpers } from "../../util/helpers.ts";
import { toWorker } from "../../util/toWorker.ts";
import type { NonEmptyArray, View } from "../../../common/types.ts";
import { showNotification } from "../../util/showNotification.ts";
import { last } from "../../../common/utils.ts";

type Player = View<"roster">["players"][number];

export const ptModifiers: NonEmptyArray<{
	ptModifier: number;
	className: string;
	text: string;
	title: string;
}> = [
	{
		ptModifier: 0,
		className: "pt-modifier-0",
		text: "0",
		title: "No playing time",
	},
	{
		ptModifier: 0.75,
		className: "pt-modifier-1",
		text: "-",
		title: "Less playing time",
	},
	{
		ptModifier: 1,
		className: "pt-modifier-2",
		text: " ",
		title: "Normal playing time",
	},
	{
		ptModifier: 1.25,
		className: "pt-modifier-3",
		text: "+",
		title: "More playing time",
	},
	{
		ptModifier: 1.5,
		className: "pt-modifier-4",
		text: "++",
		title: "Even more playing time",
	},
];

const PlayingTime = ({ p, userTid }: { p: Player; userTid: number }) => {
	const { ptModifier, className } =
		ptModifiers.find(({ ptModifier }) => ptModifier >= p.ptModifier) ??
		last(ptModifiers);

	return (
		<select
			className={`form-select pt-modifier-select ${className}`}
			value={ptModifier}
			onChange={async (event) => {
				const ptModifier = event.currentTarget.value;

				// NEVER UPDATE AI TEAMS
				// This shouldn't be necessary, but just in case...
				if (p.tid !== userTid) {
					return;
				}

				try {
					await toWorker("main", "updatePlayingTime", {
						pid: p.pid,
						ptModifier: helpers.localeParseFloat(ptModifier),
					});
				} catch (error) {
					// Reset if error
					showNotification({
						type: "error",
						text: `Error updating playing time: ${error.message}`,
					});
					throw error;
				}
			}}
			aria-label="Playing time modifier"
		>
			{ptModifiers.map(({ text, ptModifier, title }) => {
				return (
					<option
						key={ptModifier}
						value={ptModifier}
						// Include the visible text, for voice control users
						aria-label={text === " " ? title : `${text} ${title}`}
					>
						{text}
					</option>
				);
			})}
		</select>
	);
};

export default PlayingTime;
