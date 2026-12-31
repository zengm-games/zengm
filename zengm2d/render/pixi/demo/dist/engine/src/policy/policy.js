/**
 * Contrat de politique de decision (spec section 7.2).
 * Le moteur ne connait que cette interface : il peut donc fonctionner avec la
 * politique heuristique (repli) ou avec le modele entraine.
 */
                                                         
                                                           
                                        
                                     
                                                     
                                               
                                            
                                                            

                                
	            
	               
	          
	          
	           
	           
	                        
	              
	                                                                                       
	                
	                 
	                              
  

/** Contexte de transition/contre-attaque, calcule par le moteur (sans RNG). */
                                 
	                                                                                   
	                
	                                                                      
	                   
	                                                                  
	                         
	                                                                       
	                            
	                              
	                            
	                                                                            
	                                 
	                                                                
	                        
  

                          
	             
	                            
	                                                                   
	           
	              
	                     
	                          
	                  
	               
	                       
	                  
	                                                            
	                          
	                                                                       
	                      
	                                                                               
	                  
	                                                                              
	                    
	   
	                                                                              
	                                                                          
	   
	                                        
	                                                                       
	                                      
	                                                                              
	                      
	                                        
	                    
	                                      
	                
	                                                                             
	                     
	                                                                                
	                                                               
	                                                     
	                   
	                                                                          
	                                                                    
	                                                                          
	                                   
	                                                                      
	                      
	                                                           
	                     
	                                                                 
	                         
	                                                                
	                                      
	                                            
	                              
	                                                                       
	                          
	                                                               
	                               
	                 
	                                                          
	         
  

                              
	            
	               
	                    
	                   
	                 
	                 
  

/**
 * Destinataires de passe indexes par slot (schema v3).
 *
 * L'index d'un `PASS_TO_<k>` est defini ici une seule fois : coequiipers sur le
 * terrain, porteur exclu, tries par pid croissant. La construction du masque
 * (`simulation.ts`), la politique heuristique, la politique neuronale et
 * l'export dataset passent tous par cette fonction — sinon une meme action
 * designerait deux joueurs differents selon le code chemin.
 */
export const passTargets = (
	players                             ,
	team          ,
	handlerPid               ,
)           =>
	players
		.filter((p) => p.onCourt && p.team === team && p.pid !== handlerPid)
		.map((p) => p.pid)
		.sort((a, b) => a - b);

                          
	            
	          
	          
	              
  

                              
	           
	                
	                             
	                                           
	                                     
	   
	                                                                           
	                                                                        
	   
	                                                         
 
