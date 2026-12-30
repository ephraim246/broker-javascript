import { verifyEmailTransport, sendCustomEmail, mailFailureMessage } from "../services/mailer.js";

export async function testEmailSettings(req,res) {
  const mode=String(req.body.mode || "");
  const recipient=String(req.body.recipient || "").trim();
  const finish=(type,message)=>{
    req.session.flash={[type]:message};
    return res.redirect(303,"/admin/settings/app?tab=email");
  };
  if(mode!=="verify" && mode!=="send") return finish("error","Choose a mail test.");
  if(mode==="send" && (recipient.length>254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient))) {
    return finish("error","Enter one valid test email address.");
  }
  try {
    if(mode==="verify"){
      await verifyEmailTransport();
      return finish("success","SMTP connection and authentication succeeded. No email was sent.");
    }
    const result=await sendCustomEmail({to:recipient,subject:"SMTP test",message:"This is a test message from your website's email configuration."});
    if(!result.sent) return finish("error","Test email was not sent.");
    return finish("success","The mail server accepted the test email. Check your inbox and spam folder to confirm receipt.");
  } catch(error) {
    console.error("Admin mail test failed:",error.code || "UNKNOWN");
    return finish("error",mailFailureMessage(error));
  }
}
