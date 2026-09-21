/**
 * Box score et statistiques avancees (spec section 9).
 * Les cles sont celles attendues par ZenGM (writeGameStats).
 */
             
	              
	                  
	               
	             
	            
	          
	         
	          
                    

export const createEmptyPlayerStats = ()              => ({
	min: 0,
	pts: 0,
	fg: 0,
	fga: 0,
	tp: 0,
	tpa: 0,
	ft: 0,
	fta: 0,
	orb: 0,
	drb: 0,
	ast: 0,
	stl: 0,
	blk: 0,
	tov: 0,
	pf: 0,
	plusMinus: 0,
});

export const createEmptyTeamStats = ()            => ({
	pts: 0,
	fg: 0,
	fga: 0,
	tp: 0,
	tpa: 0,
	ft: 0,
	fta: 0,
	orb: 0,
	drb: 0,
	ast: 0,
	stl: 0,
	blk: 0,
	tov: 0,
	pf: 0,
	poss: 0,
});

/** Hollinger Game Score : indicateur synthetique de performance individuelle. */
export const gameScore = (s             )         =>
	s.pts +
	0.4 * s.fg -
	0.7 * s.fga -
	0.4 * (s.fta - s.ft) +
	0.7 * s.orb +
	0.3 * s.drb +
	s.stl +
	0.7 * s.ast +
	0.7 * s.blk -
	0.4 * s.pf -
	s.tov;

                              
	                                
	                                  
	                                     
	                              
	                    
	             
	                              
  

export const buildBoxScore = (
	players             ,
	teamStats                        ,
	teamMeta                                                                                                ,
	overtimes        ,
	scoreByPeriod                         ,
	extras                ,
	foulsByPeriod                      ,
    
	                                    
	                  
	                                       
) => {
	const build = (side          )               => {
		const roster = players
			.filter((p) => p.team === side)
			.slice()
			.sort((a, b) => {
				// Titulaires d'abord, puis temps de jeu decroissant, puis pid.
				if (a.startedGame !== b.startedGame) {
					return a.startedGame ? -1 : 1;
				}
				if (b.secondsPlayed !== a.secondsPlayed) {
					return b.secondsPlayed - a.secondsPlayed;
				}
				return a.pid - b.pid;
			});
		const list                   = roster.map((p) => {
			const rounded              = { ...p.stat };
			rounded.min = Math.round((p.secondsPlayed / 60) * 10) / 10;
			return {
				...rounded,
				pid: p.pid,
				name: p.name,
				pos: p.pos,
				jerseyNumber: p.jersey,
				injured: p.injured,
				injuryGamesRemaining: p.injuryGamesRemaining,
				startedGame: p.startedGame,
				gameScore: Math.round(gameScore(p.stat) * 10) / 10,
			};
		});
		const meta = teamMeta[side];
		return {
			...teamStats[side],
			tid: meta.tid,
			abbrev: meta.abbrev,
			name: meta.name,
			players: list,
			foulsByPeriod: foulsByPeriod[side].slice(),
		};
	};

	return { teams: [build(0), build(1)], overtimes, scoreByPeriod };
};

/** Minutes d'equipe jouees (5 joueurs x duree du match). */
export const teamMinutes = (periods        , periodSeconds        , overtimes        , overtimeSeconds        )         =>
	(periods * periodSeconds + overtimes * overtimeSeconds) / 60;

export const computeAdvancedStats = (
	teamStats                        ,
	extras                ,
	minutes        ,
)                => {
	const poss = (t           )         => {
		// Formule standard (spec 9.3) : garantit la comparabilite avec les references.
		return t.fga + 0.44 * t.fta - t.orb + t.tov;
	};

	const build = (side          )                    => {
		const t = teamStats[side];
		const other = teamStats[side === 0 ? 1 : 0];
		const p = Math.max(1, poss(t));
		const pOther = Math.max(1, poss(other));
		const fga = Math.max(1, t.fga);
		const fta = t.fta;
		return {
			poss: Math.round(p * 10) / 10,
			ortg: Math.round((100 * t.pts) / p * 10) / 10,
			drtg: Math.round((100 * other.pts) / pOther * 10) / 10,
			netRtg: Math.round(((100 * t.pts) / p - (100 * other.pts) / pOther) * 10) / 10,
			pace: Math.round(((48 * p) / Math.max(1, minutes)) * 10) / 10,
			eFgPct: Math.round((((t.fg + 0.5 * t.tp) / fga) * 1000)) / 1000,
			tsPct: Math.round((t.pts / (2 * (fga + 0.44 * fta))) * 1000) / 1000,
			tovPct: Math.round((t.tov / (fga + 0.44 * fta + t.tov)) * 1000) / 1000,
			orbPct: Math.round((t.orb / Math.max(1, t.orb + other.drb)) * 1000) / 1000,
			astPct: Math.round((t.ast / Math.max(1, t.fg)) * 1000) / 1000,
			ftr: Math.round((fta / fga) * 1000) / 1000,
			threePar: Math.round((t.tpa / fga) * 1000) / 1000,
			ptsPerPoss: Math.round((t.pts / p) * 1000) / 1000,
		};
	};

	const a = build(0);
	const b = build(1);
	return {
		teams: [a, b],
		fourFactors: [
			{ eFgPct: a.eFgPct, tovPct: a.tovPct, orbPct: a.orbPct, ftr: a.ftr },
			{ eFgPct: b.eFgPct, tovPct: b.tovPct, orbPct: b.orbPct, ftr: b.ftr },
		],
		leadChanges: extras.leadChanges,
		ties: extras.ties,
		largestLead: extras.largestLead,
		pointsInPaint: extras.pointsInPaint,
		fastBreakPoints: extras.fastBreakPoints,
		secondChancePoints: extras.secondChancePoints,
		benchPoints: extras.benchPoints,
	};
};
