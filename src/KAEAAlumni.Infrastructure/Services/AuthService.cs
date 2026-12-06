using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using KAEAAlumni.Application.DTOs;
using KAEAAlumni.Application.Interfaces;
using KAEAAlumni.Domain.Entities;
using KAEAAlumni.Domain.Enums;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;

namespace KAEAAlumni.Infrastructure.Services;

public class AuthService : IAuthService
{
    private readonly IMemberRepository _memberRepo;
    private readonly IConfiguration _config;
    private readonly IEmailBatchRepository _batchRepo;
    private readonly IRepository<EmailLog> _logRepo;
    private readonly IEmailQueue _emailQueue;

    public AuthService(
        IMemberRepository memberRepo,
        IConfiguration config,
        IEmailBatchRepository batchRepo,
        IRepository<EmailLog> logRepo,
        IEmailQueue emailQueue)
    {
        _memberRepo = memberRepo;
        _config = config;
        _batchRepo = batchRepo;
        _logRepo = logRepo;
        _emailQueue = emailQueue;
    }

    public async Task<AuthResponseDto> RegisterAsync(RegisterDto dto)
    {
        if (await _memberRepo.EmailExistsAsync(dto.Email))
            throw new InvalidOperationException("이미 등록된 이메일입니다.");

        var member = new Member
        {
            Name = dto.Name,
            Email = dto.Email.ToLower(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.Password),
            EntryYear = dto.EntryYear,
            Major = dto.Major,
            Degree = dto.Degree,
            CellPhone = dto.CellPhone,
            HomePhone = dto.HomePhone,
            AddressLine1 = dto.AddressLine1,
            AddressLine2 = dto.AddressLine2,
            City = dto.City,
            State = string.IsNullOrWhiteSpace(dto.State) ? "IL" : dto.State,
            ZipCode = dto.ZipCode,
            Bio = dto.Bio,
            Role = MemberRole.MEMBER,
            EmailVerified = false,
            EmailVerificationToken = Guid.NewGuid().ToString("N"),
            // 관리자(ADMIN) 승인 전까지는 승인 대기. 로그인은 되지만 "승인 대기" 화면만 보인다.
            Status = MemberStatus.PENDING
        };

        member.RefreshToken = GenerateRefreshToken();
        member.RefreshTokenExpiry = DateTime.UtcNow.AddDays(30);

        await _memberRepo.AddAsync(member);
        await _memberRepo.SaveChangesAsync();

        // 가입 즉시 로그인 응답을 늦추지 않도록, 인증 메일(참고용)과 관리자 알림 메일은
        // EmailDispatchService 백그라운드 큐로 넘긴다. 여기서 실패해도(예: Brevo 설정 누락)
        // 회원가입 자체는 이미 커밋되었으므로 흐름을 막지 않는다.
        try
        {
            await EnqueueVerificationEmailAsync(member);
            await EnqueueAdminNotifyEmailAsync(member);
        }
        catch
        {
            // 메일 발송 준비(배치/로그 생성) 자체가 실패해도 가입 자체는 성공으로 처리한다.
            // 실제 발송 성패는 "메일 발송 내역" 화면에서 별도로 확인/재시도한다.
        }

        return BuildAuthResponse(member);
    }

    public async Task VerifyEmailAsync(string token)
    {
        if (string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("유효하지 않은 인증 링크입니다.");

        var candidates = await _memberRepo.FindAsync(m => m.EmailVerificationToken == token);
        var member = candidates.FirstOrDefault()
            ?? throw new InvalidOperationException("유효하지 않거나 이미 사용된 인증 링크입니다.");

        member.EmailVerified = true;
        member.EmailVerificationToken = null;
        await _memberRepo.SaveChangesAsync();
    }

    public async Task ResendVerificationEmailAsync(Guid memberId)
    {
        var member = await _memberRepo.GetByIdAsync(memberId)
            ?? throw new InvalidOperationException("회원을 찾을 수 없습니다.");

        if (member.EmailVerified)
            throw new InvalidOperationException("이미 인증된 이메일입니다.");

        member.EmailVerificationToken = Guid.NewGuid().ToString("N");
        await _memberRepo.SaveChangesAsync();

        await EnqueueVerificationEmailAsync(member);
    }

    // CORS와 같은 Frontend:Url 설정(콤마로 여러 origin 나열 가능)에서 링크에 쓸 첫 번째
    // origin 하나만 뽑아 쓴다.
    private string GetFrontendUrl()
        => (_config["Frontend:Url"] ?? "http://localhost:5173")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .FirstOrDefault() ?? "http://localhost:5173";

    // 인증 메일(참고용) — 배치 1건 + 로그 1건으로 만들어 "메일 발송 내역" 화면에도 남긴다.
    private async Task EnqueueVerificationEmailAsync(Member member)
    {
        var link = $"{GetFrontendUrl()}/verify-email?token={member.EmailVerificationToken}";
        var batch = new EmailBatch
        {
            Kind = EmailKind.SIGNUP_VERIFY,
            Subject = "[고려대학교 미중서부 교우회] 이메일 인증을 완료해주세요",
            Body =
                $"{member.Name} 님, 안녕하세요.\n\n" +
                "고려대학교 미중서부 교우회(KAEA) 교우 명부 등록을 환영합니다.\n\n" +
                "아래 링크를 클릭하시면 이메일 인증이 완료됩니다:\n\n" +
                $"{link}\n\n" +
                "교우 명부 등록은 교우회 관리자 확인 후 승인되며, 승인되면 별도로 안내 메일을 보내드립니다.\n\n" +
                "감사합니다.\n고려대학교 미중서부 교우회",
            RecipientCount = 1,
            SentByName = "시스템(자동발송)",
        };
        await _batchRepo.AddAsync(batch);
        await _batchRepo.SaveChangesAsync();

        await _logRepo.AddAsync(new EmailLog
        {
            BatchId = batch.Id,
            MemberId = member.Id,
            ToEmail = member.Email,
            ToName = member.Name,
        });
        await _logRepo.SaveChangesAsync();

        await _emailQueue.EnqueueAsync(batch.Id);
    }

    // 신규 가입 관리자 알림 — 활성 상태의 임원(OFFICER)/관리자(ADMIN) 전원에게 발송.
    private async Task EnqueueAdminNotifyEmailAsync(Member newMember)
    {
        var admins = (await _memberRepo.FindAsync(
                m => m.IsActive && (m.Role == MemberRole.ADMIN || m.Role == MemberRole.OFFICER)))
            .Where(m => !string.IsNullOrWhiteSpace(m.Email))
            .ToList();

        if (admins.Count == 0) return; // 알릴 관리자/임원이 없으면 조용히 넘어간다.

        var batch = new EmailBatch
        {
            Kind = EmailKind.NEW_MEMBER_ADMIN_NOTIFY,
            Subject = $"[고려대학교 미중서부 교우회] 신규 교우 명부 등록 (승인 대기): {newMember.Name}",
            Body =
                "새로운 교우님이 명부 등록을 신청하셨습니다. 관리자(ADMIN) 승인 전까지는 승인 대기 상태입니다.\n\n" +
                $"성명: {newMember.Name}\n" +
                $"이메일: {newMember.Email}\n" +
                $"학번(입학년도): {newMember.EntryYear}\n" +
                $"학과: {newMember.Major}\n" +
                $"학위: {newMember.Degree}\n" +
                $"휴대전화: {newMember.CellPhone}\n\n" +
                $"관리자 페이지(교우 권한 관리)에서 승인 또는 거절해주세요: {GetFrontendUrl()}/admin/members",
            RecipientCount = admins.Count,
            SentByName = "시스템(자동발송)",
        };
        await _batchRepo.AddAsync(batch);
        await _batchRepo.SaveChangesAsync();

        foreach (var admin in admins)
        {
            await _logRepo.AddAsync(new EmailLog
            {
                BatchId = batch.Id,
                MemberId = admin.Id,
                ToEmail = admin.Email,
                ToName = admin.Name,
            });
        }
        await _logRepo.SaveChangesAsync();

        await _emailQueue.EnqueueAsync(batch.Id);
    }

    // 교우 명부 등록 승인 안내 — 승인된 본인에게 1건 발송 ("메일 발송 내역"에도 기록).
    public async Task EnqueueApprovalEmailAsync(Member member)
    {
        if (string.IsNullOrWhiteSpace(member.Email)) return;

        var batch = new EmailBatch
        {
            Kind = EmailKind.MEMBER_APPROVED,
            Subject = "[고려대학교 미중서부 교우회] 교우 명부 등록이 승인되었습니다",
            Body =
                $"{member.Name} 님, 안녕하세요.\n\n" +
                "고려대학교 미중서부 교우회(KAEA) 교우 명부 등록이 승인되었습니다.\n" +
                "이제 로그인하시면 회원 전용 게시판, 행사 참가신청 등 모든 기능을 이용하실 수 있습니다.\n\n" +
                $"{GetFrontendUrl()}/login\n\n" +
                "감사합니다.\n고려대학교 미중서부 교우회",
            RecipientCount = 1,
            SentByName = "시스템(자동발송)",
        };
        await _batchRepo.AddAsync(batch);
        await _batchRepo.SaveChangesAsync();

        await _logRepo.AddAsync(new EmailLog
        {
            BatchId = batch.Id,
            MemberId = member.Id,
            ToEmail = member.Email,
            ToName = member.Name,
        });
        await _logRepo.SaveChangesAsync();

        await _emailQueue.EnqueueAsync(batch.Id);
    }

    // ── 비밀번호 재설정 ──────────────────────────────────
    // 메일 본문에 이 자리표시자를 넣어 두면 EmailDispatchService가 수신자마다 자기 재설정 링크로
    // 바꿔서 보낸다 (한 배치에 본문은 하나뿐이라, 회원별로 다른 링크를 넣기 위한 장치).
    public const string ResetLinkPlaceholder = "{{RESET_LINK}}";

    private static string NewResetToken()
    {
        var bytes = new byte[32];
        RandomNumberGenerator.Fill(bytes);
        // URL에 그대로 넣을 수 있도록 base64url
        return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    // "비밀번호 찾기" — 1시간짜리 링크를 본인에게 보낸다.
    // 등록되지 않은 이메일이어도 똑같이 조용히 끝낸다 (어떤 이메일이 회원인지 밖에서 알 수 없게).
    public async Task RequestPasswordResetAsync(string email)
    {
        if (string.IsNullOrWhiteSpace(email)) return;

        var member = await _memberRepo.GetByEmailAsync(email.Trim().ToLower());
        if (member == null || !member.IsActive || member.Status == MemberStatus.REJECTED) return;

        member.PasswordResetToken = NewResetToken();
        member.PasswordResetExpiry = DateTime.UtcNow.AddHours(1);
        await _memberRepo.SaveChangesAsync();

        var batch = new EmailBatch
        {
            Kind = EmailKind.PASSWORD_RESET,
            Subject = "[고려대학교 미중서부 교우회] 비밀번호 재설정 안내",
            Body =
                $"{member.Name} 님, 안녕하세요.\n\n" +
                "비밀번호 재설정 요청을 받았습니다. 아래 링크에서 새 비밀번호를 설정해 주세요 (1시간 동안 유효합니다):\n\n" +
                $"{ResetLinkPlaceholder}\n\n" +
                "본인이 요청하지 않았다면 이 메일은 무시하셔도 됩니다. 비밀번호는 바뀌지 않습니다.\n\n" +
                "감사합니다.\n고려대학교 미중서부 교우회",
            RecipientCount = 1,
            SentByName = "시스템(자동발송)",
        };
        await _batchRepo.AddAsync(batch);
        await _batchRepo.SaveChangesAsync();

        await _logRepo.AddAsync(new EmailLog
        {
            BatchId = batch.Id,
            MemberId = member.Id,
            ToEmail = member.Email,
            ToName = member.Name,
        });
        await _logRepo.SaveChangesAsync();

        await _emailQueue.EnqueueAsync(batch.Id);
    }

    // 링크의 토큰으로 새 비밀번호 저장. 토큰은 한 번 쓰면 사라진다.
    public async Task ResetPasswordAsync(string token, string newPassword)
    {
        if (string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("유효하지 않은 링크입니다.");
        if (string.IsNullOrWhiteSpace(newPassword) || newPassword.Length < 8)
            throw new InvalidOperationException("새 비밀번호는 8자 이상이어야 합니다.");

        var member = (await _memberRepo.FindAsync(m => m.PasswordResetToken == token)).FirstOrDefault()
            ?? throw new InvalidOperationException("유효하지 않거나 이미 사용된 링크입니다. '비밀번호 찾기'에서 다시 받아 주세요.");

        if (member.PasswordResetExpiry == null || member.PasswordResetExpiry < DateTime.UtcNow)
            throw new InvalidOperationException("링크 유효기간이 지났습니다. '비밀번호 찾기'에서 다시 받아 주세요.");

        if (!member.IsActive || member.Status == MemberStatus.REJECTED)
            throw new InvalidOperationException("사용할 수 없는 계정입니다. 교우회 관리자에게 문의해주세요.");

        member.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
        member.PasswordResetToken = null;
        member.PasswordResetExpiry = null;
        // 메일로 받은 링크를 열었으니 이메일 주소도 확인된 것으로 본다.
        member.EmailVerified = true;
        member.EmailVerificationToken = null;
        // 예전 로그인 세션은 끊는다.
        member.RefreshToken = null;
        member.RefreshTokenExpiry = null;
        await _memberRepo.SaveChangesAsync();
    }

    // 지금 공통 비밀번호를 쓰는 계정 찾기 (관리자 본인 제외).
    // BCrypt 해시는 계정마다 소금(salt)이 달라 해시끼리 비교할 수 없어서, 입력받은 공통 비밀번호로
    // 계정마다 검증해 본다. 계정당 0.1초 안팎이라 병렬로 돌린다.
    private async Task<List<Member>> FindCommonPasswordTargetsAsync(string commonPassword, Guid excludeMemberId)
    {
        if (string.IsNullOrEmpty(commonPassword))
            throw new InvalidOperationException("현재 공통 비밀번호를 입력해주세요.");

        var candidates = (await _memberRepo.FindAsync(
                m => m.IsActive && m.Status != MemberStatus.REJECTED && m.Id != excludeMemberId))
            .Where(m => !string.IsNullOrWhiteSpace(m.Email) && !string.IsNullOrEmpty(m.PasswordHash))
            .ToList();

        return candidates
            .AsParallel()
            .Where(m =>
            {
                try { return BCrypt.Net.BCrypt.Verify(commonPassword, m.PasswordHash); }
                catch { return false; } // 형식이 잘못된 해시는 대상에서 뺀다
            })
            .OrderBy(m => m.Name)
            .ToList();
    }

    public async Task<BulkPasswordResetResultDto> FindCommonPasswordMembersAsync(string commonPassword, Guid excludeMemberId)
    {
        var targets = await FindCommonPasswordTargetsAsync(commonPassword, excludeMemberId);
        return new BulkPasswordResetResultDto(
            targets.Count,
            targets.Select(m => new BulkPasswordResetTargetDto(m.Id, m.Name, m.Email)).ToList());
    }

    // 관리자 일괄 발송: 공통 비밀번호를 쓰는 계정마다 7일짜리 링크를 만들고, 공통 비밀번호는 즉시 무효화한다.
    public async Task<BulkPasswordResetResultDto> SendBulkPasswordResetAsync(string commonPassword, Guid senderId, string senderName)
    {
        var targets = await FindCommonPasswordTargetsAsync(commonPassword, senderId);
        if (targets.Count == 0)
            return new BulkPasswordResetResultDto(0, new List<BulkPasswordResetTargetDto>());

        var expiry = DateTime.UtcNow.AddDays(7);
        foreach (var m in targets)
        {
            m.PasswordResetToken = NewResetToken();
            m.PasswordResetExpiry = expiry;
            // 공통 비밀번호 즉시 무효화 — 아무도 모르는 임의 값으로 바꾼다.
            m.PasswordHash = BCrypt.Net.BCrypt.HashPassword(NewResetToken());
            m.RefreshToken = null;
            m.RefreshTokenExpiry = null;
        }
        await _memberRepo.SaveChangesAsync();

        var batch = new EmailBatch
        {
            Kind = EmailKind.PASSWORD_RESET,
            Subject = "[고려대학교 미중서부 교우회] 홈페이지 비밀번호를 새로 설정해 주세요",
            Body =
                "교우님, 안녕하세요.\n\n" +
                "고려대학교 미중서부 교우회 홈페이지(kuchicago.org)의 보안을 위해, 그동안 여러 계정이 함께 쓰던 " +
                "초기 비밀번호를 더 이상 사용할 수 없도록 변경했습니다.\n\n" +
                "아래 링크에서 교우님만의 새 비밀번호를 설정해 주세요 (7일 동안 유효합니다):\n\n" +
                $"{ResetLinkPlaceholder}\n\n" +
                "링크 유효기간이 지났다면 홈페이지 로그인 화면의 '비밀번호를 잊으셨나요?'에서 다시 받으실 수 있습니다.\n\n" +
                "감사합니다.\n고려대학교 미중서부 교우회",
            RecipientCount = targets.Count,
            SentBy = senderId,
            SentByName = senderName,
        };
        await _batchRepo.AddAsync(batch);
        await _batchRepo.SaveChangesAsync();

        foreach (var m in targets)
        {
            await _logRepo.AddAsync(new EmailLog
            {
                BatchId = batch.Id,
                MemberId = m.Id,
                ToEmail = m.Email,
                ToName = m.Name,
            });
        }
        await _logRepo.SaveChangesAsync();

        await _emailQueue.EnqueueAsync(batch.Id);

        return new BulkPasswordResetResultDto(
            targets.Count,
            targets.Select(m => new BulkPasswordResetTargetDto(m.Id, m.Name, m.Email)).ToList());
    }

    private const string RejectedMessage = "교우 명부 등록이 승인되지 않은 계정입니다. 교우회 관리자에게 문의해주세요.";

    public async Task<AuthResponseDto> LoginAsync(LoginDto dto)
    {
        var member = await _memberRepo.GetByEmailAsync(dto.Email.ToLower())
            ?? throw new UnauthorizedAccessException("이메일 또는 비밀번호가 올바르지 않습니다.");

        if (!BCrypt.Net.BCrypt.Verify(dto.Password, member.PasswordHash))
            throw new UnauthorizedAccessException("이메일 또는 비밀번호가 올바르지 않습니다.");

        if (!member.IsActive)
            throw new UnauthorizedAccessException("등록이 취소된 계정입니다. 교우회 관리자에게 문의해주세요.");

        if (member.Status == MemberStatus.REJECTED)
            throw new UnauthorizedAccessException(RejectedMessage);

        member.RefreshToken = GenerateRefreshToken();
        member.RefreshTokenExpiry = DateTime.UtcNow.AddDays(30);
        await _memberRepo.SaveChangesAsync();

        return BuildAuthResponse(member);
    }

    public async Task<AuthResponseDto> RefreshTokenAsync(string refreshToken)
    {
        var members = await _memberRepo.FindAsync(m => m.RefreshToken == refreshToken);
        var member = members.FirstOrDefault()
            ?? throw new UnauthorizedAccessException("유효하지 않은 리프레시 토큰입니다.");

        if (member.RefreshTokenExpiry < DateTime.UtcNow)
            throw new UnauthorizedAccessException("리프레시 토큰이 만료되었습니다.");

        if (!member.IsActive)
            throw new UnauthorizedAccessException("등록이 취소된 계정입니다. 교우회 관리자에게 문의해주세요.");

        if (member.Status == MemberStatus.REJECTED)
            throw new UnauthorizedAccessException(RejectedMessage);

        member.RefreshToken = GenerateRefreshToken();
        member.RefreshTokenExpiry = DateTime.UtcNow.AddDays(30);
        await _memberRepo.SaveChangesAsync();

        return BuildAuthResponse(member);
    }

    public string GenerateAccessToken(Member member)
    {
        var key = new SymmetricSecurityKey(
            Encoding.UTF8.GetBytes(_config["Jwt:Secret"]!));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, member.Id.ToString()),
            new Claim(ClaimTypes.Email, member.Email),
            new Claim(ClaimTypes.Name, member.Name),
            new Claim(ClaimTypes.Role, member.Role.ToString()),
            // 회계 담당(임원 직책 "회계")은 관리자가 아니어도 회비 수납 등록 권한이 필요해
            // 토큰에 직책을 함께 담아 PaymentsController에서 확인합니다.
            new Claim("OfficerTitle", member.OfficerTitle ?? ""),
            // 승인 대기(PENDING) 회원은 PendingMemberMiddleware가 회원 전용 API를 막는다.
            // 이 클레임이 없는 예전 토큰은 승인된 회원으로 취급한다.
            new Claim("MemberStatus", member.Status.ToString())
        };

        var token = new JwtSecurityToken(
            issuer: _config["Jwt:Issuer"],
            audience: _config["Jwt:Audience"],
            claims: claims,
            expires: DateTime.UtcNow.AddMinutes(
                int.Parse(_config["Jwt:ExpiryMinutes"] ?? "1440")),
            signingCredentials: creds
        );

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public string GenerateRefreshToken()
    {
        var bytes = new byte[64];
        using var rng = RandomNumberGenerator.Create();
        rng.GetBytes(bytes);
        return Convert.ToBase64String(bytes);
    }

    private AuthResponseDto BuildAuthResponse(Member member) => new(
        AccessToken: GenerateAccessToken(member),
        RefreshToken: member.RefreshToken!,
        Member: new MemberDto(
            member.Id, member.Name, member.Email, member.EntryYear, member.Major,
            member.Degree, member.CellPhone, member.HomePhone, member.AddressLine1,
            member.AddressLine2, member.City, member.State, member.ZipCode,
            member.Bio, member.Role.ToString(), member.OfficerTitle, member.PhotoUrl,
            member.EmailVerified, member.Status.ToString()
        )
    );
}
