import type { Part, Chain } from './food-model';
export const brandName:Record<Chain,string>={mcd:"McDonald's",hj:"Hungry Jack's"};
const rows: [string,string,Chain,number,number,number,number,string][] = [
  ["mcd-big-mac","Big Mac","mcd",2600.0,28.7,46.5,34.4,"https://www.mcdonalds.com/au/en-au/menu/beef/big-mac.html"],
  ["mcd-cheeseburger","Cheeseburger","mcd",1330.0,15.3,31.0,14.3,"https://www.mcdonalds.com/au/en-au/menu/beef/cheeseburger.html"],
  ["mcd-double-cheeseburger","Double Cheeseburger","mcd",2010.0,26.2,34.4,25.9,"https://www.mcdonalds.com/au/en-au/menu/beef/double-cheeseburger.html"],
  ["mcd-quarter-pounder","Quarter Pounder","mcd",2280.0,31.1,37.0,29.2,"https://www.mcdonalds.com/au/en-au/menu/beef/quarter-pounder.html"],
  ["mcd-mcchicken","McChicken","mcd",1800.0,16.2,45.2,19.7,"https://www.mcdonalds.com/au/en-au/menu/chicken-fish/mcchicken.html"],
  ["mcd-6pc-chicken-mcnuggets","Chicken McNuggets (6 pc)","mcd",957.0,12.9,14.0,13.4,"https://www.mcdonalds.com/au/en-au/menu/chicken-fish/6pc-chicken-mcnuggets.html"],
  ["mcd-10pc-chicken-mcnuggets","Chicken McNuggets (10 pc)","mcd",1600.0,21.5,23.3,22.4,"https://www.mcdonalds.com/au/en-au/menu/chicken-fish/10pc-chicken-mcnuggets.html"],
  ["mcd-small-fries","Fries (small)","mcd",914.0,3.5,24.3,11.5,"https://www.mcdonalds.com/au/en-au/menu/sides/small-fries.html"],
  ["mcd-medium-fries","Fries (medium)","mcd",1320.0,5.0,35.2,16.6,"https://www.mcdonalds.com/au/en-au/menu/sides/medium-fries.html"],
  ["mcd-large-fries","Fries (large)","mcd",1630.0,6.1,43.3,20.5,"https://www.mcdonalds.com/au/en-au/menu/sides/large-fries.html"],
  ["mcd-oreo-cookie-mcflurry","Oreo McFlurry","mcd",1310.0,7.3,47.2,10.1,"https://www.mcdonalds.com/au/en-au/menu/desserts/oreo-cookie-mcflurry.html"],
  ["mcd-coca-cola-small","Coca-Cola (small)","mcd",397.0,0.0,23.4,0.0,"https://www.mcdonalds.com/au/en-au/menu/cold-and-frozen-drinks/coca-cola-small.html"],
  ["mcd-coca-cola-large","Coca-Cola (large)","mcd",868.0,0.0,51.1,0.0,"https://www.mcdonalds.com/au/en-au/menu/cold-and-frozen-drinks/coca-cola-large.html"],
  ["mcd-coca-cola-zero-sugar-small","Coca-Cola Zero Sugar (small)","mcd",5.0,0.0,0.2,0.0,"https://www.mcdonalds.com/au/en-au/menu/cold-and-frozen-drinks/coca-cola-zero-sugar-small.html"],
  ["mcd-coca-cola-zero-sugar-medium","Coca-Cola Zero Sugar (medium)","mcd",7.0,0.0,0.3,0.0,"https://www.mcdonalds.com/au/en-au/menu/cold-and-frozen-drinks/coca-cola-zero-sugar-medium.html"],
  ["mcd-coca-cola-zero-sugar-large","Coca-Cola Zero Sugar (large)","mcd",10.0,0.0,0.5,0.0,"https://www.mcdonalds.com/au/en-au/menu/cold-and-frozen-drinks/coca-cola-zero-sugar-large.html"],
  ["mcd-filet-o-fish","Filet-O-Fish","mcd",1410.0,14.6,34.6,14.5,"https://www.mcdonalds.com/au/en-au/menu/chicken-fish/filet-o-fish.html"],
  ["mcd-mccrispy","McCrispy","mcd",2680.0,24.5,55.0,35.1,"https://www.mcdonalds.com/au/en-au/menu/chicken-fish/mccrispy.html"],
  ["hj-whopper","Whopper","hj",2437.0,28.1,51.8,45.2,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-whopper-cheese","Whopper with Cheese","hj",2747.0,32.7,52.6,51.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-whopper-double","Double Whopper","hj",3543.0,47.4,51.8,66.3,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-whopper-double-cheese","Double Whopper with Cheese","hj",4152.0,56.4,53.1,78.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-bacon-deluxe","Bacon Deluxe","hj",2142.0,29.7,30.2,38.7,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-cheeseburger","Cheeseburger","hj",1347.0,15.8,31.4,16.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-cheeseburger-double","Double Cheeseburger","hj",1978.0,26.4,31.8,28.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Whopper-Beef-Nutritionals.pdf"],
  ["hj-chicken-royale","Chicken Royale","hj",1404.0,11.5,44.8,27.2,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Chicken-Burgers-Nutritionals.pdf"],
  ["hj-grilled-chicken-classic","Grilled Chicken Classic","hj",1465.0,22.4,29.8,17.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Chicken-Burgers-Nutritionals.pdf"],
  ["hj-jack-s-fried-chicken-classic","Jack's Fried Chicken Classic","hj",2843.0,36.1,60.3,48.3,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Chicken-Burgers-Nutritionals.pdf"],
  ["hj-chips-small","Chips (small)","hj",1063.0,3.1,33.9,11.8,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Sides-Snacks-Nutritionals_v2.pdf"],
  ["hj-chips-medium","Chips (medium)","hj",1289.0,3.8,41.1,14.3,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Sides-Snacks-Nutritionals_v2.pdf"],
  ["hj-chips-large","Chips (large)","hj",1843.0,5.4,58.8,20.4,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Sides-Snacks-Nutritionals_v2.pdf"],
  ["hj-chicken-tender-strips-3-x-pack","Chicken Tender Strips (3 pc)","hj",2393.0,23.7,31.7,39.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Sides-Snacks-Nutritionals_v2.pdf"],
  ["hj-coke-pom-small","Coca-Cola (small)","hj",612.0,0.0,36.1,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-coke-pom-medium","Coca-Cola (medium)","hj",782.0,0.0,46.1,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-coke-pom-large","Coca-Cola (large)","hj",1122.0,0.0,66.1,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-coke-zero-pom-small","Coca-Cola Zero Sugar (small)","hj",6.0,0.2,0.4,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-coke-zero-pom-medium","Coca-Cola Zero Sugar (medium)","hj",7.0,0.3,0.5,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-coke-zero-pom-large","Coca-Cola Zero Sugar (large)","hj",10.0,0.4,0.7,0.0,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Cold-Drinks-Nutritionals.pdf"],
  ["hj-storm-oreo","Oreo Storm","hj",1758.0,12.2,54.8,16.8,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Desserts-Nutritionals.pdf"],
  ["hj-soft-serve-cone","Soft Serve Cone","hj",1281.0,8.4,46.9,9.1,"https://www.hungryjacks.com.au/Upload/HJ/Media/Media/Nutritional-Guide-8-December-2026-Final-Desserts-Nutritionals.pdf"],
];
// One serving is one standard Australian menu item or one pack at its named size.
export const chainMenu:Part[]=rows.map(([id,name,brand,kj,protein,carbs,fat,source])=>({food:{id,name,brand,unit:'serve',base:1,values:{kcal:kj/4.184,protein,carbs,fat},source,detail:`${brandName[brand]} · Standard Australian serving`},amount:1}));
const normalize=(s:string)=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
export function matchesFood(p:Part, query:string){
 const {name,brand}=p.food;
 const aliases=brand==='mcd'?'McDonalds Maccas':brand==='hj'?'Hungry Jacks HJ':'';
 const foodAliases=/(fries|chips)/i.test(name)?'fries chips':/coca-cola/i.test(name)?'coke coca cola':/mcnuggets/i.test(name)?'nuggets':'';
 const fields=normalize(`${name} ${aliases} ${foodAliases}`);
 return normalize(query).split(' ').every(word=>fields.includes(word));
}
