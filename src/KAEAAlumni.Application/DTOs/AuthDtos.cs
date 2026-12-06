namespace KAEAAlumni.Application.DTOs;

// ── 신입 교우 명부 등록 (Join) ────────────────────────────
public record RegisterDto(
    string Name,
    string Email,
    string Password,
    int EntryYear,
    string Major,
    string Degree,          // "학사" | "석사" | "박사"
    string CellPhone,
    string? HomePhone,
    string? AddressLine1,
    string? AddressLine2,
    string? City,
    string State,
    string? ZipCode,
    string? Bio
);

public record LoginDto(
    string Email,
    string Password
);

public record AuthResponseDto(
    string AccessToken,
    string RefreshToken,
    MemberDto Member
);

public record MemberDto(
    Guid Id,
    string Name,
    string Email,
    int EntryYear,
    string Major,
    string Degree,
    string CellPhone,
    string? HomePhone,
    string? AddressLine1,
    string? AddressLine2,
    string? City,
    string State,
    string? ZipCode,
    string? Bio,
    string Role,
    string? OfficerTitle = null,
    string? PhotoUrl = null,
    bool EmailVerified = false,
    string Status = "APPROVED"     // PENDING | APPROVED | REJECTED
);

public record RefreshTokenDto(string RefreshToken);

public record VerifyEmailDto(string Token);

public record UpdateMemberRoleDto(string Role);

public record UpdateMemberOfficerTitleDto(string? OfficerTitle);

public record UpdateMemberActiveDto(bool IsActive);

public record UpdateMemberPhotoDto(string? PhotoUrl);

public record RejectMemberDto(string? Reason);

// ── 비밀번호 재설정 ──
public record ForgotPasswordDto(string Email);

public record ResetPasswordDto(string Token, string NewPassword);

// 관리자 일괄 발송: 지금 공통으로 쓰고 있는 비밀번호를 입력받아, 그 비밀번호를 쓰는 계정만 대상으로 한다.
public record BulkPasswordResetDto(string CommonPassword);

public record BulkPasswordResetTargetDto(Guid Id, string Name, string Email);

public record BulkPasswordResetResultDto(int Count, List<BulkPasswordResetTargetDto> Members);

public record UpdateMemberProfileDto(
    string CellPhone,
    string? HomePhone,
    string? AddressLine1,
    string? AddressLine2,
    string? City,
    string State,
    string? ZipCode,
    string? Bio
);
