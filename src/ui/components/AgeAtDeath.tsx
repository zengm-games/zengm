// If the player is shown at an age at or past when they died, show the age at death instead. undefined means show the normal age.
const getAgeAtDeathToShow = (age: number, ageAtDeath: number | null) => {
	if (ageAtDeath !== null && age >= ageAtDeath) {
		return ageAtDeath;
	}
};

const AgeAtDeath = ({
	age,
	ageAtDeath,
}: {
	age: number;
	ageAtDeath: number | null;
}) => {
	const ageAtDeathToShow = getAgeAtDeathToShow(age, ageAtDeath);
	if (ageAtDeathToShow !== undefined) {
		return (
			<span title={`Died at age ${ageAtDeathToShow}`}>{ageAtDeathToShow}*</span>
		);
	}

	return age;
};

export const wrappedAgeAtDeath = (age: number, ageAtDeath: number | null) => {
	const searchSortValue = getAgeAtDeathToShow(age, ageAtDeath) ?? age;

	return {
		value: <AgeAtDeath age={age} ageAtDeath={ageAtDeath} />,
		sortValue: searchSortValue,
		searchValue: searchSortValue,
	};
};
