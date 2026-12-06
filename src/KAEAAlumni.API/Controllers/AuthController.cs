using KAEAAlumni.API.Authorization;
using KAEAAlumni.Application.DTOs;
using KAEAAlumni.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace KAEAAlumni.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _authService;

    public AuthController(IAuthService authService)
        => _authService = authService;

    // 신입 교우 명부 등록 (회원가입)
    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterDto dto)
    {
        var result = await _authService.RegisterAsync(dto);
        return Ok(result);
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] LoginDto dto)
    {
        var result = await _authService.LoginAsync(dto);
        return Ok(result);
    }

    [HttpPost("refresh")]
    public async Task<IActionResult> Refresh([FromBody] RefreshTokenDto dto)
    {
        var result = await _authService.RefreshTokenAsync(dto.RefreshToken);
        return Ok(result);
    }

    // 이메일 인증(참고용) - 인증하지 않아도 로그인/사이트 이용에는 제한이 없습니다.
    [HttpPost("verify-email")]
    public async Task<IActionResult> VerifyEmail([FromBody] VerifyEmailDto dto)
    {
        await _authService.VerifyEmailAsync(dto.Token);
        return Ok(new { message = "이메일 인증이 완료되었습니다." });
    }

    // 비밀번호 찾기 - 등록 여부와 관계없이 항상 같은 응답 (어떤 이메일이 회원인지 밖에서 알 수 없게)
    [HttpPost("forgot-password")]
    public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordDto dto)
    {
        await _authService.RequestPasswordResetAsync(dto.Email);
        return Ok(new { message = "등록된 이메일이라면 비밀번호 재설정 링크를 보내드렸습니다. 메일함(스팸함 포함)을 확인해주세요." });
    }

    // 메일로 받은 링크의 토큰으로 새 비밀번호 설정
    [HttpPost("reset-password")]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordDto dto)
    {
        await _authService.ResetPasswordAsync(dto.Token, dto.NewPassword);
        return Ok(new { message = "새 비밀번호가 설정되었습니다. 새 비밀번호로 로그인해주세요." });
    }

    // 인증 메일 재전송 (로그인한 본인)
    [Authorize]
    [AllowPending]
    [HttpPost("resend-verification")]
    public async Task<IActionResult> ResendVerification()
    {
        var id = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        await _authService.ResendVerificationEmailAsync(id);
        return Ok(new { message = "인증 메일을 다시 보냈습니다." });
    }

    [Authorize]
    [AllowPending]
    [HttpGet("me")]
    public IActionResult Me()
    {
        var memberId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        var email = User.FindFirstValue(ClaimTypes.Email);
        var name = User.FindFirstValue(ClaimTypes.Name);
        var role = User.FindFirstValue(ClaimTypes.Role);
        return Ok(new { memberId, email, name, role });
    }
}
