import clsx from "clsx";
import type { ReactNode } from "react";
import { OverlayTrigger, Popover } from "react-bootstrap";
import type { FormattedContract } from "../../common/types.ts";
import { helpers } from "../util/helpers.ts";
import { useLocal } from "../util/local.ts";

// Contract amount doesn't need exp, which may be undefined for a range of seasons
type ContractAmountPlayer = {
	draft: {
		year: number;
	};
	contract: Pick<FormattedContract, "amount" | "rookie" | "remainingSeasons">;
};

type ContractPlayer = ContractAmountPlayer & {
	contract: FormattedContract;
};

const useJustDrafted = (p: ContractAmountPlayer) => {
	const { phase, season } = useLocal(["phase", "season"]);

	return helpers.justDrafted(p, phase, season);
};

const NON_GUARANTEED_CONTRACT_TEXT =
	"Contracts for drafted players are not guaranteed until the regular season. If you release a drafted player before then, you pay nothing.";

// For a contract with different amounts in different seasons, since the amount shown is only this season's. Clicking it shows the amount in each remaining season.
const RemainingSeasons = ({
	children,
	hangingAsterisk,
	remainingSeasons,
}: {
	children: ReactNode;
	hangingAsterisk?: boolean;
	remainingSeasons: NonNullable<FormattedContract["remainingSeasons"]>;
}) => {
	return (
		<OverlayTrigger
			trigger="click"
			placement="auto"
			overlay={
				<Popover>
					<Popover.Body>
						<ul className="list-unstyled mb-0">
							{remainingSeasons.map(({ season, amount }) => (
								<li
									key={season}
									className="d-flex justify-content-between gap-3"
								>
									<div>{season}</div>
									<div>{helpers.formatCurrency(amount, "M")}</div>
								</li>
							))}
						</ul>
					</Popover.Body>
				</Popover>
			}
			rootClose
		>
			<button
				className={clsx(
					"btn btn-link p-0 border-0 align-baseline text-reset",
					hangingAsterisk ? "position-relative" : undefined,
				)}
				title="Different amounts in different seasons"
				type="button"
			>
				{children}
				{hangingAsterisk ? <span className="position-absolute">*</span> : "*"}
			</button>
		</OverlayTrigger>
	);
};

// Shared by ContractAmount and its text version, so the search text (also used to estimate column width) matches what is displayed
const formatAmount = (
	p: ContractAmountPlayer,
	override: number | undefined,
	forColumn: boolean | undefined,
) => {
	return helpers.formatCurrency(override ?? p.contract.amount, "M", undefined, {
		fixedDecimals: forColumn,
	});
};

export const ContractAmount = ({
	forColumn,
	p,
	override,
}: {
	// Formatted to line up with other amounts in a right aligned column: fixed decimals, and the asterisk takes no width. Only use this when nothing comes after the amount, otherwise the asterisk will overlap it.
	forColumn?: boolean;
	p: ContractAmountPlayer;
	override?: number;
}) => {
	const justDrafted = useJustDrafted(p);

	const amount = (
		<span
			className={justDrafted ? "fst-italic" : undefined}
			title={justDrafted ? NON_GUARANTEED_CONTRACT_TEXT : undefined}
		>
			{formatAmount(p, override, forColumn)}
		</span>
	);

	if (override === undefined && p.contract.remainingSeasons) {
		return (
			<RemainingSeasons
				hangingAsterisk={forColumn}
				remainingSeasons={p.contract.remainingSeasons}
			>
				{amount}
			</RemainingSeasons>
		);
	}

	return amount;
};

// Text version of ContractAmount, for searching
const formatContractAmount = (
	p: ContractAmountPlayer,
	{ forColumn, override }: { forColumn?: boolean; override?: number } = {},
) => {
	const formatted = formatAmount(p, override, forColumn);
	if (override === undefined && p.contract.remainingSeasons) {
		return `${formatted}*`;
	}
	return formatted;
};

export const wrappedContractAmount = (
	p: ContractAmountPlayer,
	override?: number,
) => {
	return {
		value: <ContractAmount forColumn p={p} override={override} />,
		sortValue: p.contract.amount,
		searchValue: formatContractAmount(p, { forColumn: true, override }),
	};
};

export const ContractExp = ({
	p,
	override,
}: {
	p: ContractPlayer;
	override?: number;
}) => {
	const justDrafted = useJustDrafted(p);

	const { season } = useLocal(["season"]);
	const expiring = season === p.contract.exp;

	return (
		<span
			className={clsx({
				"fst-italic": justDrafted,
				"fw-bold": expiring,
			})}
			title={
				justDrafted
					? NON_GUARANTEED_CONTRACT_TEXT
					: expiring
						? "Expiring contract"
						: undefined
			}
		>
			{override ?? p.contract.exp}
		</span>
	);
};

export const wrappedContractExp = (p: ContractPlayer, override?: number) => {
	const formatted = override ?? p.contract.exp;

	return {
		value: <ContractExp p={p} override={override} />,
		sortValue: formatted,
		searchValue: formatted,
	};
};

export const Contract = ({ p }: { p: ContractPlayer }) => {
	const justDrafted = useJustDrafted(p);

	return (
		<>
			<ContractAmount p={p} />
			<span
				className={justDrafted ? "fst-italic" : undefined}
				title={justDrafted ? NON_GUARANTEED_CONTRACT_TEXT : undefined}
			>
				{" "}
				thru{" "}
			</span>
			<ContractExp p={p} />
		</>
	);
};

export const wrappedContract = (p: ContractPlayer) => {
	return {
		value: <Contract p={p} />,
		sortValue: p.contract.amount,
		searchValue: `${formatContractAmount(p)} thru ${p.contract.exp}`,
	};
};
