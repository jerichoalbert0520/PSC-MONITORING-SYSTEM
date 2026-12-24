PSC.register('contacts',{title:'Contact Details',one:'contact',title1:'name',cols:['name','position','office','address','emergency'],
 fields:[F('name','Full Name',R),F('position','Position',{options:POSITIONS}),F('office','Office',{options:OFFICES}),F('address','Office Address',{type:'textarea'}),F('emergency','Emergency Contact (optional)')]});
