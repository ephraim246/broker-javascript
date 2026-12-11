const supported=new Set("en es fr de it pt ru zh ja ko ar hi th vi nl sv da no fi pl cs hu ro bg hr sk sl et lv lt mt ga cy is tr uk he id ms tl".split(" "));
export function changeLanguage(req,res){const language=String(req.body.language||"");if(!supported.has(language))return res.status(400).json({success:false,message:"Unsupported language"});req.session.locale=language;res.json({success:true,message:"Language changed successfully",language})}
export function switchLanguage(req,res){const language=String(req.params.locale||"");if(supported.has(language))req.session.locale=language;res.redirect("back")}
export function getCurrentLanguage(req,res){res.json({current_language:req.session.locale||"en"})}
