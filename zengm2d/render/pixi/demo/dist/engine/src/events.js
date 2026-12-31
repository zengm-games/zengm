/**
 * Schema d'evenements `zengm2d.events.v1` (spec section 8).
 * Les evenements sont plats, serialisables, et `seq` est strictement croissant.
 */
                                           

export const EVENTS_SCHEMA = "zengm2d.events.v1";

                            
	                
	           
	           
	        
	                
	              
	        
	        
	        
	         
	           
	         
	            
	        
	              
	                
	           
	          
	                 
	             
	              
	                  
	                   
	          

                          
	                             
	            
	             
	              
	               
	                     
	                      
	                  
	                  
	                               
	                               
  

/** Fabrique d'evenements : garantit le schema et l'ordre. */
export class EventLog {
	events              ;
	seq        ;

	constructor() {
		this.events = [];
		this.seq = 0;
	}

	emit(event                                    )             {
		const full             = {
			schema: EVENTS_SCHEMA,
			seq: this.seq++,
			...event,
		};
		this.events.push(full);
		return full;
	}

	count(type                )         {
		let total = 0;
		for (const e of this.events) {
			if (e.type === type) {
				total++;
			}
		}
		return total;
	}

	lastOf(type                )                         {
		for (let i = this.events.length - 1; i >= 0; i--) {
			if (this.events[i].type === type) {
				return this.events[i];
			}
		}
		return undefined;
	}
}
