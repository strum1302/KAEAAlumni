using KAEAAlumni.API.Authorization;
using KAEAAlumni.Application.DTOs;
using KAEAAlumni.Application.Interfaces;
using KAEAAlumni.Domain.Enums;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace KAEAAlumni.API.Controllers;

// ── 전체 교우 명부/권한 관리 (Admin Console) ──────────────
[ApiController]
[Route("api/[controller]")]
public class MembersController : ControllerBase
{
    private readonly IMemberRepository _memberRepo;
    private readonly IAuthService _authService;
    private readonly ILogger<MembersController> _logger;

    public MembersController(IMemberRepository memberRepo, IAuthService authService, ILogger<MembersController> logger)
    {
        _memberRepo = memberRepo;
        _authService = authService;
        _logger = logger;
    }

    // 내 정보 조회 (마이페이지) - 승인 대기 회원도 자기 상태 확인을 위해 허용
    [Authorize]
    [AllowPending]
    [HttpGet("me")]
    public async Task<IActionResult> GetMyProfile()
    {
        var id = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var member = await _memberRepo.GetByIdAsync(id);
        if (member == null) return NotFound();

        return Ok(new MemberDto(
            member.Id, member.Name, member.Email, member.EntryYear, member.Major,
            member.Degree, member.CellPhone, member.HomePhone, member.AddressLine1,
            member.AddressLine2, member.City, member.State, member.ZipCode,
            member.Bio, member.Role.ToString(), member.OfficerTitle, member.PhotoUrl,
            member.EmailVerified, member.Status.ToString()));
    }

    // 내 정보 수정
    [Authorize]
    [HttpPut("me")]
    public async Task<IActionResult> UpdateMyProfile([FromBody] UpdateMemberProfileDto dto)
    {
        var id = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var member = await _memberRepo.GetByIdAsync(id);
        if (member == null) return NotFound();

        member.CellPhone = dto.CellPhone;
        member.HomePhone = dto.HomePhone;
        member.AddressLine1 = dto.AddressLine1;
        member.AddressLine2 = dto.AddressLine2;
        member.City = dto.City;
        member.State = dto.State;
        member.ZipCode = dto.ZipCode;
        member.Bio = dto.Bio;

        await _memberRepo.SaveChangesAsync();
        return NoContent();
    }

    // 내 비밀번호 변경 - 현재 비밀번호 확인 후 새 비밀번호로 교체
    [Authorize]
    [HttpPut("me/password")]
    public async Task<IActionResult> ChangeMyPassword([FromBody] ChangePasswordDto dto)
    {
        var id = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var member = await _memberRepo.GetByIdAsync(id);
        if (member == null) return NotFound();

        if (!BCrypt.Net.BCrypt.Verify(dto.CurrentPassword, member.PasswordHash))
            return BadRequest(new { message = "현재 비밀번호가 올바르지 않습니다." });

        if (string.IsNullOrWhiteSpace(dto.NewPassword) || dto.NewPassword.Length < 8)
            return BadRequest(new { message = "새 비밀번호는 8자 이상이어야 합니다." });

        member.PasswordHash = BCrypt.Net.BCrypt.HashPassword(dto.NewPassword);
        await _memberRepo.SaveChangesAsync();
        return Ok(new { message = "비밀번호가 변경되었습니다." });
    }

    // 전체 회원 목록 (Officer/Admin) - includeInactive=true 시 등록 취소된 회원도 함께 조회
    [Authorize(Roles = "OFFICER,ADMIN")]
    [HttpGet]
    public async Task<IActionResult> GetAllMembers([FromQuery] bool includeInactive = false)
    {
        var members = await _memberRepo.GetAllAsync();
        var result = members
            .Where(m => includeInactive || m.IsActive)
            .Select(m => new
            {
                m.Id, m.Name, m.Email, m.EntryYear, m.Major, m.Degree,
                m.City, m.State, Role = m.Role.ToString(), m.OfficerTitle, m.IsActive, m.PhotoUrl, m.CreatedAt,
                m.EmailVerified, Status = m.Status.ToString(), m.StatusReason, m.ApprovedAt, m.CellPhone
            });
        return Ok(result);
    }

    // 교우 명부 등록 승인 (Admin 전용) - 승인 대기/거절 상태 회원을 승인하고 본인에게 안내 메일 발송
    [Authorize(Roles = "ADMIN")]
    [HttpPost("{id}/approve")]
    public async Task<IActionResult> Approve(Guid id)
    {
        var currentId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        if (member.Status == MemberStatus.APPROVED)
            return BadRequest(new { message = $"{member.Name} 님은 이미 승인된 회원입니다." });

        member.Status = MemberStatus.APPROVED;
        member.ApprovedAt = DateTime.UtcNow;
        member.ApprovedById = currentId;
        member.StatusReason = null;
        await _memberRepo.SaveChangesAsync();

        // 승인 자체는 이미 저장됐으므로, 메일 준비가 실패해도 승인은 성공으로 처리한다.
        // 실제 발송 성패는 "메일 발송 내역" 화면에서 확인/재시도한다.
        try
        {
            await _authService.EnqueueApprovalEmailAsync(member);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "승인 안내 메일 준비 실패: {MemberId}", member.Id);
        }

        return Ok(new { message = $"{member.Name} 님의 교우 명부 등록을 승인했습니다. 안내 메일을 보냈습니다." });
    }

    // 교우 명부 등록 거절 (Admin 전용) - 기록은 남기고 로그인 영구 차단. 승인 대기 회원만 대상.
    [Authorize(Roles = "ADMIN")]
    [HttpPost("{id}/reject")]
    public async Task<IActionResult> Reject(Guid id, [FromBody] RejectMemberDto dto)
    {
        var currentId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        if (member.Status != MemberStatus.PENDING)
            return BadRequest(new { message = "승인 대기 중인 회원만 거절할 수 있습니다. 승인된 회원은 '등록취소'를 이용하세요." });

        member.Status = MemberStatus.REJECTED;
        member.ApprovedAt = DateTime.UtcNow;
        member.ApprovedById = currentId;
        member.StatusReason = string.IsNullOrWhiteSpace(dto.Reason) ? null : dto.Reason.Trim();
        // 이미 로그인해 있던 세션이 토큰 갱신으로 이어지지 않도록 리프레시 토큰을 끊는다.
        member.RefreshToken = null;
        member.RefreshTokenExpiry = null;
        await _memberRepo.SaveChangesAsync();

        return Ok(new { message = $"{member.Name} 님의 교우 명부 등록을 거절했습니다." });
    }

    // 비밀번호 재설정 안내 일괄 발송 - 대상 확인 (Admin 전용)
    // 지금 공통으로 쓰는 비밀번호를 입력받아, 그 비밀번호로 로그인되는 계정만 골라낸다 (관리자 본인 제외).
    [Authorize(Roles = "ADMIN")]
    [HttpPost("password-reset/preview")]
    public async Task<IActionResult> PreviewBulkPasswordReset([FromBody] BulkPasswordResetDto dto)
    {
        var currentId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var result = await _authService.FindCommonPasswordMembersAsync(dto.CommonPassword, currentId);
        return Ok(result);
    }

    // 비밀번호 재설정 안내 일괄 발송 (Admin 전용)
    // 대상 계정의 공통 비밀번호를 즉시 무효화하고, 회원마다 7일짜리 재설정 링크를 메일로 보낸다.
    [Authorize(Roles = "ADMIN")]
    [HttpPost("password-reset/send")]
    public async Task<IActionResult> SendBulkPasswordReset([FromBody] BulkPasswordResetDto dto)
    {
        var currentId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var currentName = User.FindFirstValue(ClaimTypes.Name) ?? "관리자";
        var result = await _authService.SendBulkPasswordResetAsync(dto.CommonPassword, currentId, currentName);
        return Ok(new
        {
            result.Count,
            result.Members,
            message = result.Count == 0
                ? "입력한 비밀번호를 쓰는 계정이 없습니다."
                : $"{result.Count}명에게 비밀번호 재설정 안내 메일을 보냈습니다. 기존 공통 비밀번호는 더 이상 사용할 수 없습니다."
        });
    }

    // 임원진 목록 (공개 - 교우회 소개 페이지) - 활성 회원만 노출
    [HttpGet("officers")]
    public async Task<IActionResult> GetOfficers()
    {
        var officers = await _memberRepo.FindAsync(
            m => m.OfficerTitle != null && m.OfficerTitle != "" && m.IsActive && m.Status == MemberStatus.APPROVED);
        var result = officers.Select(m => new
        {
            m.Id, m.Name, m.EntryYear, m.Major, m.OfficerTitle, m.PhotoUrl
        });
        return Ok(result);
    }

    // 회원 권한 변경 (Admin 전용)
    [Authorize(Roles = "ADMIN")]
    [HttpPut("{id}/role")]
    public async Task<IActionResult> UpdateRole(Guid id, [FromBody] UpdateMemberRoleDto dto)
    {
        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        if (!Enum.TryParse<MemberRole>(dto.Role, true, out var role))
            return BadRequest(new { message = "유효하지 않은 권한입니다. (MEMBER, YT, OFFICER, ADMIN)" });

        member.Role = role;
        await _memberRepo.SaveChangesAsync();
        return Ok(new { message = $"{member.Name} 님의 권한이 {role}(으)로 변경되었습니다." });
    }

    // 임원 직책 변경 (Admin 전용) - 빈 문자열/null 전달 시 직책 해제
    [Authorize(Roles = "ADMIN")]
    [HttpPut("{id}/officer-title")]
    public async Task<IActionResult> UpdateOfficerTitle(Guid id, [FromBody] UpdateMemberOfficerTitleDto dto)
    {
        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        member.OfficerTitle = string.IsNullOrWhiteSpace(dto.OfficerTitle) ? null : dto.OfficerTitle.Trim();
        await _memberRepo.SaveChangesAsync();
        return Ok(new { message = $"{member.Name} 님의 직책이 변경되었습니다." });
    }

    // 회원 등록 취소 / 재등록 (Admin 전용) - 실제로 삭제하지 않고 is_active만 변경 (soft delete)
    // 비활성 회원은 로그인이 차단되고, 임원진/기본 목록에서는 제외됩니다.
    [Authorize(Roles = "ADMIN")]
    [HttpPut("{id}/active")]
    public async Task<IActionResult> UpdateActive(Guid id, [FromBody] UpdateMemberActiveDto dto)
    {
        var currentId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        if (id == currentId && !dto.IsActive)
            return BadRequest(new { message = "본인 계정은 이 화면에서 비활성화할 수 없습니다." });

        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        member.IsActive = dto.IsActive;
        await _memberRepo.SaveChangesAsync();

        var message = dto.IsActive
            ? $"{member.Name} 님이 다시 활성화되었습니다."
            : $"{member.Name} 님의 등록이 취소되었습니다.";
        return Ok(new { message });
    }

    // 프로필 사진 등록/변경 (Admin 전용) - PhotoUrl이 비어있으면 사진 제거
    [Authorize(Roles = "ADMIN")]
    [HttpPut("{id}/photo")]
    public async Task<IActionResult> UpdatePhoto(Guid id, [FromBody] UpdateMemberPhotoDto dto)
    {
        var member = await _memberRepo.GetByIdAsync(id)
            ?? throw new KeyNotFoundException("회원을 찾을 수 없습니다.");

        member.PhotoUrl = string.IsNullOrWhiteSpace(dto.PhotoUrl) ? null : dto.PhotoUrl;
        await _memberRepo.SaveChangesAsync();
        return Ok(new { message = $"{member.Name} 님의 사진이 업데이트되었습니다." });
    }
}
