import { helpers } from "../../util/helpers.ts";
import type { View } from "../../../common/types.ts";

export const Inbox = ({
	messages,
}: {
	messages: NonNullable<View<"leagueDashboard">["messages"]>;
}) => {
	return (
		<>
			<h2>Inbox</h2>
			{messages.length === 0 ? (
				<p>No messages!</p>
			) : (
				<>
					<table className="table table-sm messages-table">
						<tbody>
							{messages.map((m) => (
								<tr key={m.mid} className={m.read ? undefined : "fw-bold"}>
									<td className="year">
										<a href={helpers.leagueUrl(["message", m.mid])}>{m.year}</a>
									</td>
									<td className="from">
										<a href={helpers.leagueUrl(["message", m.mid])}>{m.from}</a>
									</td>
								</tr>
							))}
						</tbody>
					</table>
					<p>
						<a href={helpers.leagueUrl(["inbox"])}>» All Messages</a>
					</p>
				</>
			)}
		</>
	);
};
