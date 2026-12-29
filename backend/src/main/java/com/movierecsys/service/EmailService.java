package com.movierecsys.service;

import com.movierecsys.config.AppProperties;
import jakarta.mail.internet.MimeMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
@Slf4j
public class EmailService {

    private final AppProperties props;

    @Autowired(required = false)
    private JavaMailSender mailSender;

    public String buildVerifyUrl(String verifyToken) {
        return props.getMail().getFrontendBaseUrl() + "/login?verifyToken=" + verifyToken;
    }

    @Async
    public void sendVerificationEmail(String toEmail, String username, String verifyToken, String otpCode) {
        String verifyUrl = buildVerifyUrl(verifyToken);

        if (!props.getMail().isEnabled() || mailSender == null) {
            log.info("[DEV GMAIL VERIFICATION] To: {} | OTP Code: {} | Link: {}", toEmail, otpCode, verifyUrl);
            return;
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(props.getMail().getFrom(), "MOVIE REC (No-Reply)");
            helper.setTo(toEmail);
            helper.setSubject("[MOVIE REC] Verification Code: " + otpCode + " — Confirm your Gmail");

            String html = """
                <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; background: #14131D; color: #f1f5f9; border-radius: 20px; border: 1px solid rgba(255,255,255,0.1);">
                  <div style="text-align: center; margin-bottom: 20px;">
                    <span style="font-size: 24px; font-weight: 900; letter-spacing: 2px; color: #ffffff;">MOVIE </span>
                    <span style="font-size: 20px; font-weight: 900; background: linear-gradient(90deg, #9333ea, #ec4899); color: #ffffff; padding: 3px 10px; border-radius: 8px;">REC</span>
                  </div>
                  <p style="font-size: 14px; color: #e2e8f0;">Hello <strong>%s</strong>,</p>
                  <p style="font-size: 13px; color: #cbd5e1; line-height: 1.6;">
                    You are signing in or registering with <strong>%s</strong> on Movie Rec. Use the 6-digit verification code below or click the confirmation button to activate your account:
                  </p>
                  <div style="text-align: center; margin: 22px 0; padding: 16px; background: #1D1B29; border-radius: 14px; border: 1px solid rgba(245, 197, 24, 0.35);">
                    <div style="font-size: 11px; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px;">Verification Code</div>
                    <div style="font-size: 30px; font-weight: 900; letter-spacing: 8px; color: #F5C518; font-family: monospace;">%s</div>
                  </div>
                  <p style="text-align: center; margin: 26px 0;">
                    <a href="%s" style="background: linear-gradient(90deg, #9333ea, #ec4899); color: #ffffff; padding: 13px 28px; text-decoration: none; border-radius: 999px; font-weight: bold; font-size: 13px; display: inline-block;">
                      Confirm Gmail & Sign In Now
                    </a>
                  </p>
                  <p style="font-size: 11px; color: #64748b; word-break: break-all;">
                    Or paste this link into your browser:<br/>
                    <a href="%s" style="color: #a855f7;">%s</a>
                  </p>
                </div>
                """.formatted(username, toEmail, otpCode, verifyUrl, verifyUrl, verifyUrl);

            helper.setText(html, true);
            mailSender.send(message);
            log.info("Sent verification email (OTP + Link) to {}", toEmail);
        } catch (Exception e) {
            log.warn("Failed to send verification email to {}: {}", toEmail, e.getMessage());
        }
    }

    @Async
    public void sendVerificationEmail(String toEmail, String username, String verifyToken) {
        sendVerificationEmail(toEmail, username, verifyToken, "------");
    }
}
